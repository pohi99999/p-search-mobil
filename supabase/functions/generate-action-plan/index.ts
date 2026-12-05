import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { actionPlanErrorResponse } from './errors.ts';
import { generateText } from '../_shared/llm.ts';
import { getSubscriptionTier, isPro } from '../_shared/entitlement.ts';
import { foreignMatchIds } from '../_shared/match-ownership.ts';
import { extractNextSteps, stripMarkdownFence } from './tasks.ts';
import { budapestDay, dueDateOf, grantDeadlineDay } from './due-date.ts';
import { companyContext, mentionsMissingData, NO_MISSING_DATA_RULE, planGrantSection } from '../_shared/company-context.ts';
import { actionPlanHint, grantKind } from '../_shared/grant-kind.ts';

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') || '';

const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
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

    // Pro-kapu (owner döntés 2026-09-12): a Copilot akcióterv a Pro csomag része.
    const tier = await getSubscriptionTier(supabaseClient, user.id);
    if (!isPro(tier)) {
      return new Response(
        JSON.stringify({ error: 'A Copilot akcióterv a Pro csomag része. Válts Pro-ra a használatához.', code: 'pro_required' }),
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

    // 3. Generatív AI inicializálása
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
    if (!geminiApiKey) {
      throw new Error('GEMINI_API_KEY nincs beállítva');
    }

    // Handle generic plan (no match provided)
    if (matchesData.length === 0) {
      matchesData.push(null);
    }

    // 4. Gemini hívások párhuzamosan (batch AI generation)
    const aiResults = await Promise.all(
      matchesData.map(async (matchItem: any) => {
        let grantTitle = "Pályázati Felkészülési Terv";
        let grantData = null;

        if (matchItem?.grants) {
          grantTitle = `${matchItem.grants.title} - Felkészülési Terv`;
          grantData = matchItem.grants;
        }

        // Card e388efe1: the plan knows the programme type; a loan or a hybrid gets its own next steps.
        // P-Search kör 2 (Irisz P1-1): the plan gets the grant as the document does (grantContext: type, amount,
        // deadline, eligibility, each only when filled), and its next steps are timed to the deadline.
        const kindHint = grantData ? actionPlanHint(grantKind(grantData.grant_type)) : '';

        const systemPrompt = `Te egy Professzionális Pályázati és Digitalizációs Szakértő Copilot vagy.
A feladatod egy strukturált, Markdown formátumú "Pályázati Akcióterv" generálása az alábbi adatok alapján.
Az akciótervnek tartalmaznia kell:
1. Célok (Goals)
2. Javasolt Pályázatok (Recommended Grants) - ha van konkrét pályázat, emeld ki
3. Következő Lépések (Next Steps) - konkrét, cselekvésre ösztönző feladatok

Cég adatai:
${companyContext(businessData ?? {})}

${grantData ? `${planGrantSection(grantData)}\n` : ''}${kindHint ? `\n${kindHint}\n` : ''}

Eddigi beszélgetés előzményei (ha van):
${chat_history ? JSON.stringify(chat_history) : 'Nincs előzmény'}

${NO_MISSING_DATA_RULE}

Kérlek, generáld le az akciótervet magyar nyelven, Markdown formátumban. Ne tegyél semmilyen egyéb szöveget a válaszba, csak a Markdownt.`;

        // Shared helper: one retry on 429/503, then a typed error (temperature 1.0 = the model
        // default the SDK call used, so the plans read the same as before).
        let generatedMarkdown = await generateText(systemPrompt, geminiApiKey, { temperature: 1.0 });
        // Still talks about missing data ("nincs megadva", "feltételezzük"; card 431a496e): ONE regeneration with a reminder.
        if (mentionsMissingData(generatedMarkdown)) {
          console.warn('Az akcióterv hiányzó adatot említett, újragenerálás emlékeztetővel.');
          generatedMarkdown = await generateText(`${systemPrompt}\n\nAz előző változat hiányzó adatot említett. Ilyen kifejezés (nincs megadva, ismeretlen, feltételezzük) ne szerepeljen.`, geminiApiKey, { temperature: 1.0 });
        }

        return {
          match_id: matchItem?.id || null,
          title: grantTitle,
          grant_deadline: grantDeadlineDay(grantData?.deadline),
          // the ```markdown fence Gemini wraps the answer in is not part of the plan (card a815756f)
          markdown: stripMarkdownFence(generatedMarkdown),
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

      // Only the "Következő lépések" section: title = the step, description = its sub-points (card a815756f)
      const extractedTasks = extractNextSteps(res.markdown).map((t, k) => ({
        plan_id: plan.id,
        title: t.title,
        description: t.description || 'Az akcióterv „Következő lépések” részéből.',
        status: 'todo',
        order_index: k + 1,
        // round 12-09 (3): the step's "Határidő:" / "Időzítés:" line as a date, null when it names none
        due_date: dueDateOf(t.description, today, res.grant_deadline),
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
    // Gemini 429/503 -> {code, error} with that status; anything else a generic 500 (errors.ts).
    return actionPlanErrorResponse(err, corsHeaders);
  }
});
