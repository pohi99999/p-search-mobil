// The account was just deleted here, for the sign-in screen that opens in its place. It is said once and stored nowhere.
let deleted = false;

export const markAccountDeleted = () => { deleted = true; };
export const wasAccountDeleted = () => deleted;
export const forgetAccountDeleted = () => { deleted = false; };
