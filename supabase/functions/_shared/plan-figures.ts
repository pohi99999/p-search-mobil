// The figures of an action plan (Ellenőr 15692, live on 2027-01-01: the plan asked for "legalább két árajánlatot" where the call wants three).
// The prompt only: the model is told to write no figure that the data above it does not have. Nothing is taken out of its answer.

/** Stands after the company, the call and the check in the prompt: "fent" is what the model was given. */
export const FIGURES_RULE =
  `Számot (darabszám, összeg, százalék, létszám, időtartam, dátum) csak akkor írj, ha fent szerepel, betűvel írva se találj ki. Ha nem tudod, hány darab vagy mennyi idő kell, a felhívásra hivatkozz: "kérj annyi árajánlatot, amennyit a felhívás előír". A lépések sorszáma maradhat.`;
