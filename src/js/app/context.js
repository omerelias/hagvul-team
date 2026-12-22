// What every screen gets: the data, the UI kit, and who is holding the phone.
import store from '../core/store.js';
import CONFIG from '../config.js';
import * as ui from '../ui/index.js';

export const MODULE_IDS = ['orders', 'schedule', 'safety', 'docs', 'board'];
export const modules = {}; // filled in by main.js as the files arrive

// ---------- people ----------
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'he');
export const employees = () => store.list('employees').filter(e => e.active !== false).sort(byName);
export const allEmployees = () => store.list('employees');
export const empName = id => { const e = store.get('employees', id); return e ? e.name : '—'; };

// Demo mode has no sign-in: the person is picked from a list.
const LS_DEMO_ME = 'hg:me';
export function pickDemoPerson(id) {
  if (id) localStorage.setItem(LS_DEMO_ME, id); else localStorage.removeItem(LS_DEMO_ME);
  const e = id && store.get('employees', id);
  store.me = e ? { id, name: e.name, role: e.role } : null;
  window.dispatchEvent(new Event('hg:me'));
}
export function me() {
  if (store.mode === 'local') {
    const id = localStorage.getItem(LS_DEMO_ME), e = id && store.get('employees', id);
    return e && e.active !== false ? e : null;
  }
  if (!store.me || store.status === 'signed-out') return null;
  return store.get('employees', store.me.id) || { ...store.me, jobs: [] };
}
// Only decides what is shown. What is allowed is decided by the server.
export const isManager = () => { const m = me(); return !!m && m.role === 'manager'; };

// facts about the bakery that don't belong in the code: {address, licence, inspectionDate, inspectionOffice}
export const business = () => store.get('settings', 'business') || {};

export const ctx = {
  store, ui, CONFIG, modules,
  me, isManager, employees, allEmployees, empName, business,
  // waits for a sheet's own history step to finish, so a late 'back' never undoes the move
  nav: path => ui.whenHistoryIdle(() => { location.hash = '#/' + path.replace(/^#?\/?/, ''); }),
  module: id => modules[id],
};
