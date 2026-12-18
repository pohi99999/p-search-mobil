import { PurchasesError } from 'react-native-purchases';

export const isPurchasesError = (error: unknown): error is PurchasesError => {
  return typeof error === 'object' && error !== null && 'code' in error;
};

export const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

// For a request that got no answer at all: only then is the user's connection the thing to check.
export const NO_ANSWER_TEXT = 'Nem értük el a szervert. Ellenőrizd az internetkapcsolatot, és próbáld újra.';

export const formatChatErrorMessage = (err: unknown): string => {
  const errorMessage = getErrorMessage(err);

  if (errorMessage && errorMessage.includes('Sajnálom')) {
    return errorMessage;
  }

  // Card [J]: the raw error ("Failed to send a request to the Edge Function") reached the chat bubble in English.
  // It is logged by the caller (useCopilotChat logger.error); the user gets one plain Hungarian sentence.
  // With a status the server did answer, so the user's connection is not the fault.
  if ((err as { context?: { status?: number } } | null)?.context?.status) {
    return 'Sajnálom, a Copilot most nem tudott válaszolni. Próbáld újra egy kicsit később.';
  }
  return 'Sajnálom, a Copilot most nem érhető el. Ellenőrizd az internetkapcsolatot, és küldd el újra a kérdést.';
};
