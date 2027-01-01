import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { actionPlanErrorResponse } from './errors.ts';
import { generateText } from '../_shared/llm.ts';
import { getSubscriptionTier, isPro } from '../_shared/entitlement.ts';
import { foreignMatchIds } from '../_shared/match-ownership.ts';
import { extractNextSteps, joinCheckSteps, stripMarkdownFence } from './tasks.ts';
import { budapestDay, dueDateOf, grantDeadlineDay } from './due-date.ts';
import { companyContext, mentionsMissingData, NO_MISSING_DATA_RULE, planGrantSection } from '../_shared/company-context.ts';
import { addressesFormally, PLAN_TEGEZES_RULE, TEGEZES_REMINDER } from '../_shared/address.ts';
import { actionPlanHint, callsItSupport, FUNDING_REMINDER, grantKind } from '../_shared/grant-kind.ts';
import { answerPrompt, answerTask, grantAnswer, loadCallTexts, PLAN_ANSWER_RULE } from '../_shared/eligibility-answer.ts';
import { sectorNotice, sectorRule, withNotice } from '../_shared/call-sector.ts';
import { FIGURES_RULE, figuresReminder, givenFigures, inventedFigures, withoutInventedFigures } from '../_shared/plan-figures.ts';
import { CLAIM_REMINDER, claimsEligibility, withoutClaims } from '../_shared/eligibility-claims.ts';
import { loadGrantWindows, withGrantWindow } from '../_shared/grant-windows.ts';

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') || '';

const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export async function handler(req: Request): Promise<Response> {
  // CORS preflight kérések kezelése
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Nincs hitelesítési fejléc' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Supabase kliens példányosítása a bejelentkezett felhasználó JWT tokenjével
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    );

    // Paraméterek beolvasása a kérésből
    const { business_profile_id, match_id, match_ids, chat_history } = await req.json();

    if (!business_profile_id) {
      return new Response(JSON.stringify({ error: 'business_profile_id megadása kötelező' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const matchesToProcess = match_ids || (match_id ? [match_id] : []);

    // 1 & 2. Párhuzamosan megpróbáljuk lekérni a cég és a pályázatok adatait
    const businessPromise = supabaseClient
      .from('business_profiles')
      .select('*')
      .eq('id', business_profile_id)
      .single();

    const matchesPromise = matchesToProcess.length > 0
      ? supabaseClient
          .from('grant_matches')
          .select('*, grants(*)')
          .in('id', matchesToProcess)
      : Promise.resolve({ data: [], error: null });

    const [businessResult, matchesResult] = await Promise.all([
      businessPromise,
      matchesPromise,
    ]);

    const {
      data: { user },
      error: userError,
    } = await supabaseClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: businessData, error: businessError } = businessResult;
    if (businessError) throw businessError;

    if (businessData.user_id !== user.id) {
      return new Response(
        JSON.stringify({
          error: 'Hozzáférés megtagadva (403): Nem te vagy a cégprofil tulajdonosa',
        }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // Pro-kapu (owner döntés 2026-09-12): az akcióterv a Pro csomag része. One name since 2026-12-30: "Akcióterv".
    const tier = await getSubscriptionTier(supabaseClient, user.id);
    if (!isPro(tier)) {
      return new Response(
        JSON.stringify({ error: 'Az akcióterv a Pro csomag része. Válts Pro-ra a használatához.', code: 'pro_required' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // Ellenőrizzük a pályázatokat
    if (matchesToProcess.length > 0) {
      const { data: matchesData, error: matchError } = matchesResult;
      if (matchError || !matchesData || matchesData.length === 0) {
        return new Response(
          JSON.stringify({
            error: 'A megadott pályázati egyezés(ek) nem található(k)',
          }),
          {
            status: 404,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          },
        );
      }

      // Ellenőrizzük a hozzáférést. A grant_matches tulajdonos-oszlopa `business_id`
      // (nem business_profile_id): a rossz mezőnév minden találatot idegennek
      // mutatott, és a tulajdonos saját találatára is 403 jött (2026-09-25).
      if (foreignMatchIds(matchesData, business_profile_id).length > 0) {
        return new Response(
          JSON.stringify({
            error:
              'Hozzáférés megtagadva (403): Egy vagy több match_id nem tartozik ehhez a cégprofilhoz',
          }),
          {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          },
        );
      }
    }

    const matchesData = matchesResult.data || [];

    // Handle generic plan (no match provided)
    if (matchesData.length === 0) {
      matchesData.push(null);
    }

    // The closing that counts now, not the last one of a call with several submission windows (Marveen 11336).
    const [windows, calls] = matchesData.some((m: any) => m?.grants)
      ? await Promise.all([loadGrantWindows(supabaseClient), loadCallTexts(supabaseClient)])
      : [[], null];

    // 4. Modellhívások párhuzamosan
    const aiResults = await Promise.all(
      matchesData.map(async (matchItem: any) => {
        // The saved title carries the feature's one name, "Akcióterv" (owner, 2026-12-30). Plans saved before keep theirs;
        // the app shows those under the one name too (src/lib/planTitle.ts).
        let grantTitle = "Pályázati akcióterv";
        let grantData = null;

        if (matchItem?.grants) {
          grantTitle = `${matchItem.grants.title} - Akcióterv`;
          grantData = withGrantWindow(matchItem.grants, windows);
        }

        // Card e388efe1: the plan knows the programme type; a loan or a hybrid gets its own next steps.
        // P-Search kör 2 (Irisz P1-1): the plan gets the grant as the document does (grantContext: type, amount,
        // deadline, eligibility, each only when filled), and its next steps are timed to the deadline.
        const eligibility = grantData ? grantAnswer(grantData, calls, businessData) : null;
        const kind = grantKind(grantData?.grant_type);
        const kindHint = grantData ? actionPlanHint(kind) : '';
        const company = companyContext(businessData ?? {});
        const grantSection = grantData ? planGrantSection(grantData) : '';
        const check = eligibility ? answerPrompt(eligibility) : '';
        const history = chat_history ? JSON.stringify(chat_history) : '';
        // The only figures the plan may have (Ellenőr 15692: "legalább két árajánlat", the call asks for three).
        const given = givenFigures([company, grantSection, check, history].join('\n'));

        const systemPrompt = `Te egy Professzionális Pályázati és Digitalizációs Szakértő Copilot vagy.
A feladatod egy strukturált, Markdown formátumú "Pályázati Akcióterv" generálása az alábbi adatok alapján.
Az akciótervnek tartalmaznia kell:
1. Célok (Goals)
2. Javasolt Pályázatok (Recommended Grants) - ha van konkrét pályázat, emeld ki
3. Következő Lépések (Next Steps) - konkrét, cselekvésre ösztönző feladatok

Cég adatai:
${company}

${grantSection ? `${grantSection}\n` : ''}${eligibility ? `\n${check}\n${PLAN_ANSWER_RULE}\n${sectorRule(eligibility.sector)}\n` : ''}${kindHint ? `\n${kindHint}\n` : ''}

Eddigi beszélgetés előzményei (ha van):
${history || 'Nincs előzmény'}

${NO_MISSING_DATA_RULE}

${FIGURES_RULE}

${PLAN_TEGEZES_RULE}

Kérlek, generáld le az akciótervet magyar nyelven, Markdown formátumban. Ne tegyél semmilyen egyéb szöveget a válaszba, csak a Markdownt.`;

        // Shared helper: one more try where it can help, then a typed error with a Hungarian text.
        let generatedMarkdown = await generateText(systemPrompt);
        // Still talks about missing data ("nincs megadva", "feltételezzük"; card 431a496e): ONE regeneration with a reminder.
        // The same one for a claim about eligibility (Marveen 11376). A failed one keeps the first plan (Marveen 11443);
        // what still claims is taken out below.
        const invented = inventedFigures(stripMarkdownFence(generatedMarkdown), given);
        const reminders = [
          ...(invented.length > 0 ? [figuresReminder(invented)] : []),
          ...(mentionsMissingData(generatedMarkdown) ? ['Az előző változat hiányzó adatot említett. Ilyen kifejezés (nincs megadva, ismeretlen, feltételezzük) ne szerepeljen.'] : []),
          ...(claimsEligibility(generatedMarkdown, eligibility) ? [CLAIM_REMINDER] : []),
          // Péter's live test (2026-12-11): the steps said "Ön", and venture capital was called support.
          ...(addressesFormally(generatedMarkdown) ? [TEGEZES_REMINDER] : []),
          ...(callsItSupport(generatedMarkdown, kind, [grantData?.title, grantData?.grant_type, grantData?.provider]) ? [FUNDING_REMINDER] : []),
        ];
        if (reminders.length > 0) {
          console.warn(`Az akcióterv ${reminders.length} tiltott dolgot említett, újragenerálás emlékeztetővel.`);
          const again = await generateText(`${systemPrompt}\n\n${reminders.join('\n')}`).catch((err: unknown) => {
            console.warn('Az újragenerálás nem sikerült, az első változat marad:', err instanceof Error ? err.name : 'hiba');
            return '';
          });
          generatedMarkdown = again || generatedMarkdown;
        }
        // the ```markdown fence a model wraps the answer in is not part of the plan (card a815756f)
        const markdown = withoutInventedFigures(stripMarkdownFence(generatedMarkdown), given);
        const text = withoutClaims(markdown, eligibility).text;

        return {
          match_id: matchItem?.id || null,
          title: grantTitle,
          grant_deadline: grantDeadlineDay(grantData?.deadline),
          markdown: eligibility ? withNotice(text, sectorNotice(eligibility.sector)) : text,
          // Only the "Következő lépések" section: title = the step, description = its sub-points (card a815756f). Read from
          // the whole text, so the sub-points of a step that is left out do not end up under another one.
          ...joinCheckSteps(
            eligibility ? answerTask(eligibility) : null,
            extractNextSteps(markdown, (text, before) => withoutClaims(text, eligibility, before).text),
            [grantData?.title],
          ),
        };
      })
    );

    // 5. Akcióterv (action_plan) rekordok beszúrása bulk formában
    const plansToInsert = aiResults.map((res) => ({
      business_profile_id,
      match_id: res.match_id,
      title: res.title,
      ai_context: {
        generated_by: "AI Edge Function",
        version: "1.1",
        markdown_plan: res.markdown,
      },
    }));

    const { data: insertedPlans, error: plansError } = await supabaseClient
      .from("action_plans")
      .insert(plansToInsert)
      .select();

    if (plansError) throw plansError;

    // 6. Feladatok kinyerése a Markdownból és bulk mentése action_tasks-ba
    const allTasksToInsert: any[] = [];
    const today = budapestDay(new Date());

    for (let i = 0; i < aiResults.length; i++) {
      const res = aiResults[i];
      const plan = insertedPlans[i];

      const extractedTasks = [...(res.first ? [res.first] : []), ...res.steps].map((t, k) => ({
        plan_id: plan.id,
        title: t.title,
        description: t.description || 'Az akcióterv „Következő lépések” részéből.',
        status: 'todo',
        order_index: k + 1,
        // round 12-09 (3): the step's "Határidő:" / "Időzítés:" line as a date, null when it names none. Our own first
        // task is the result of the check: it has a deadline only when a step joined to it names one.
        due_date: dueDateOf(t === res.first ? res.joined : t.description, today, res.grant_deadline),
      }));

      if (extractedTasks.length > 0) {
        allTasksToInsert.push(...extractedTasks);
      } else {
        allTasksToInsert.push({
          plan_id: plan.id,
          title: 'Akcióterv áttekintése',
          description: 'Olvasd el a generált akciótervet.',
          status: 'todo',
          order_index: 1,
          due_date: null,
        });
      }
    }

    let { data: insertedTasks, error: tasksError } = await supabaseClient
      .from('action_tasks')
      .insert(allTasksToInsert)
      .select();
    // The due_date column comes with a migration the owner applies by hand: until then PostgREST answers PGRST204
    // (column not in the schema cache), and the plan must still get its tasks, only without the dates.
    if (tasksError?.code === 'PGRST204') {
      console.warn('action_tasks.due_date hiányzik (migráció még nincs alkalmazva), feladatok határidő nélkül.');
      ({ data: insertedTasks, error: tasksError } = await supabaseClient
        .from('action_tasks')
        .insert(allTasksToInsert.map(({ due_date: _due, ...task }) => task))
        .select());
    }

    if (tasksError) throw tasksError;

    return new Response(
      JSON.stringify({
        message: 'Akcióterv(ek) sikeresen legenerálva',
        plans: insertedPlans,
        tasks: insertedTasks,
        // Ha csak 1 generálódott (kompatibilitás), visszatérünk sima "plan"-nel is
        plan: insertedPlans[0],
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      },
    );
  } catch (err: unknown) {
    // No AI answer -> 503 {code, error}; anything else a generic 500 (errors.ts).
    return actionPlanErrorResponse(err, corsHeaders);
  }
}

if (import.meta.main) {
  serve(handler);
}
