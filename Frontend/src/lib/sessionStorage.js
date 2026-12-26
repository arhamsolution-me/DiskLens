// Keep session-only logins scoped to the tab, including token refreshes.
const preference = 'disklens-session-only';
export function setPersistence(remember) {
  if (remember) sessionStorage.removeItem(preference);
  else sessionStorage.setItem(preference, '1');
}
function currentStore() {
  return sessionStorage.getItem(preference) ? sessionStorage : localStorage;
}
export const authStorage = {
  getItem(key) { return currentStore().getItem(key); },
  setItem(key, value) {
    const store = currentStore();
    store.setItem(key, value);
    (store === localStorage ? sessionStorage : localStorage).removeItem(key);
  },
  removeItem(key) {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  },
};
