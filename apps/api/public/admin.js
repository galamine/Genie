/**
 * Genie admin portal: companies, people and invite codes. Plain JavaScript, served by the API project itself.
 * All text goes in through textContent, never as HTML, because company and user names are typed by customers.
 */
const app = document.getElementById('app');
const TOKEN = 'genie-admin-token'; // sessionStorage: gone when the tab closes
const state = { user: null, tab: 'companies', companies: [], users: [], invites: [], error: '', open: new Set() };

/** h('div', { class: 'x', onclick }, 'text', child) */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k === 'class' ? 'className' : k] = v;
    else if (k === 'class') el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== false && c !== undefined));
  return el;
}
const date = (s) => (s ? new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');
const chip = (text, kind = '') => h('span', { class: `chip ${kind}` }, text);

async function api(path, method = 'GET', body) {
  const token = sessionStorage.getItem(TOKEN);
  let res;
  try {
    res = await fetch(path, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) } });
  } catch { throw new Error('Cannot reach Genie. Check your internet connection.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { signOut(); }
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.');
  return data;
}

function signOut() { sessionStorage.removeItem(TOKEN); state.user = null; render(); }

async function load() {
  const [c, u, i] = await Promise.all([api('/api/admin/companies'), api('/api/admin/users'), api('/api/admin/invites')]);
  Object.assign(state, { companies: c.companies, users: u.users, invites: i.invites, user: true });
}

/** Runs a change, reloads the lists, and shows any error at the top. */
async function run(work) {
  state.error = '';
  try { await work(); await load(); } catch (e) { state.error = e.message; }
  render();
}

function modal(...content) {
  const d = h('dialog', { onclose: () => d.remove() }, ...content);
  document.body.append(d);
  d.showModal();
  return d;
}
function confirmThen(title, text, action, work) {
  const d = modal(h('h2', {}, title), h('p', { class: 'muted' }, text), h('div', { class: 'acts' },
    h('button', { class: 'btn', onclick: () => d.close() }, 'Cancel'),
    h('button', { class: 'btn danger', onclick: () => { d.close(); run(work); } }, action)));
}

function inviteDialog(orgId = null) {
  const company = h('select', {}, h('option', { value: '' }, 'A new company'), state.companies.filter((c) => c.active).map((c) => h('option', { value: c.id, selected: c.id === orgId }, c.name)));
  const uses = h('input', { type: 'number', min: 1, max: 100, value: 5, required: true });
  const err = h('div', { class: 'error', hidden: true });
  const d = modal(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      const { code, expiresAt } = await api('/api/admin/invites', 'POST', { orgId: company.value || null, maxUses: Number(uses.value) });
      const copy = h('button', { class: 'btn primary', type: 'button', onclick: async () => { await navigator.clipboard.writeText(code); copy.textContent = 'Copied'; } }, 'Copy code');
      d.replaceChildren(h('h2', {}, 'Invite code'), h('div', { class: 'code' }, code),
        h('p', { class: 'muted small' }, `Shown only once. Works until ${date(expiresAt)}, for ${uses.value} ${uses.value === '1' ? 'person' : 'people'}.`),
        h('div', { class: 'acts' }, copy, h('button', { class: 'btn', onclick: () => { d.close(); run(async () => {}); } }, 'Done')));
    } catch (x) { err.textContent = x.message; err.hidden = false; }
  } },
  h('h2', {}, 'New invite code'), err,
  h('label', {}, 'For', company),
  h('label', {}, 'How many people can use it', uses),
  h('p', { class: 'muted small' }, 'For a new company, the first person fills in the company profile and becomes its admin. Everyone else joins as an operator.'),
  h('div', { class: 'acts' }, h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary' }, 'Create code'))));
}

function passwordDialog() {
  const input = (autocomplete) => h('input', { type: 'password', autocomplete, required: true, maxLength: 72 });
  const current = input('current-password'), next = input('new-password'), again = input('new-password');
  const err = h('div', { class: 'error', role: 'alert', hidden: true });
  const d = modal(h('form', { onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true;
    try {
      if (next.value !== again.value) throw new Error('The new passwords do not match.');
      const { token } = await api('/api/auth/password', 'POST', { current: current.value, next: next.value });
      sessionStorage.setItem(TOKEN, token);
      d.replaceChildren(h('h2', {}, 'Password changed'), h('p', { class: 'muted' }, 'Every other device is signed out, including the extension.'), h('div', { class: 'acts' }, h('button', { class: 'btn primary', onclick: () => d.close() }, 'Done')));
    } catch (x) { err.textContent = x.message; err.hidden = false; if (!state.user) d.close(); }
  } },
  h('h2', {}, 'Change password'), err,
  h('label', {}, 'Current password', current), h('label', {}, 'New password (at least 10 characters)', next), h('label', {}, 'New password again', again),
  h('div', { class: 'acts' }, h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary' }, 'Change password'))));
}

function companyRow(c) {
  const people = state.users.filter((u) => u.orgId === c.id);
  const mine = people.some((u) => u.role === 'genie_admin');
  const cap = h('input', { type: 'number', min: 0, placeholder: 'No limit', value: c.monthlyCap ?? '', 'aria-label': `Monthly limit for ${c.name}` });
  const profile = [['Country', c.country], ['Contact', c.contactName], ['Phone', c.phone], ['Email', c.email], ['Licence / CR', c.licenceNo], ['Joined', date(c.createdAt)]];
  return h('details', { class: 'card company', open: state.open.has(c.id), ontoggle: (e) => state.open[e.target.open ? 'add' : 'delete'](c.id) },
    h('summary', {},
      h('div', {}, h('b', {}, c.name), h('div', { class: 'muted small' }, c.country ? `${c.contactName} · ${c.country}` : 'Profile not completed')),
      h('div', { class: 'opt' }, `${c.users} ${c.users === 1 ? 'person' : 'people'}`),
      h('div', { class: 'opt' }, `${c.readsThisMonth}${c.monthlyCap === null ? '' : ` of ${c.monthlyCap}`} reads`),
      h('div', { class: 'opt muted small' }, `Last read: ${date(c.lastRead)}`),
      !c.active ? chip('Off', 'bad') : c.monthlyCap !== null && c.readsThisMonth >= c.monthlyCap ? chip('Limit reached', 'warn') : chip('Active', 'ok')),
    h('div', { class: 'cols' },
      h('div', {}, h('h3', {}, 'Profile'), h('dl', {}, profile.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v || '—')])),
        h('h3', { style: 'margin-top:18px' }, 'Monthly read limit'),
        h('form', { class: 'cap', onsubmit: (e) => { e.preventDefault(); run(() => api('/api/admin/companies', 'PATCH', { id: c.id, monthlyCap: cap.value === '' ? null : Number(cap.value) })); } }, cap, h('button', { class: 'btn sm' }, 'Save')),
        h('p', { class: 'muted small' }, `${c.failedThisMonth} failed this month (not counted)`)),
      h('div', {}, h('h3', {}, 'People'), h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Name', 'Email', 'Role', 'Access'].map((t) => h('th', {}, t)))),
        h('tbody', {}, people.length ? people.map(personRow) : h('tr', {}, h('td', { colSpan: 4, class: 'muted' }, 'Nobody has signed up yet.')))))),
    ),
    h('div', { class: 'acts' },
      c.active && h('button', { class: 'btn sm', onclick: () => inviteDialog(c.id) }, 'Invite people'),
      !mine && (c.active
        ? h('button', { class: 'btn sm', onclick: () => confirmThen(`Turn off ${c.name}?`, 'Everyone in this company is locked out straight away. You can turn it back on at any time.', 'Turn off', () => api('/api/admin/companies', 'PATCH', { id: c.id, active: false })) }, 'Turn off company')
        : h('button', { class: 'btn sm primary', onclick: () => run(() => api('/api/admin/companies', 'PATCH', { id: c.id, active: true })) }, 'Turn on company'))));
}

function personRow(u) {
  const fixed = u.role === 'genie_admin';
  const patch = (set) => api('/api/admin/users', 'PATCH', { id: u.id, ...set });
  return h('tr', {},
    h('td', {}, u.name || '—'), h('td', {}, u.email),
    h('td', {}, fixed ? chip('Genie admin', 'info') : h('select', { 'aria-label': `Role of ${u.email}`, onchange: (e) => run(() => patch({ role: e.target.value })) },
      h('option', { value: 'operator', selected: u.role === 'operator' }, 'Operator'), h('option', { value: 'org_admin', selected: u.role === 'org_admin' }, 'Company admin'))),
    h('td', {}, fixed ? chip('On', 'ok') : u.active
      ? h('button', { class: 'btn sm', onclick: () => confirmThen(`Turn off ${u.email}?`, 'They are signed out straight away and cannot sign in again until you turn them back on.', 'Turn off', () => patch({ active: false })) }, 'Turn off')
      : h('button', { class: 'btn sm primary', onclick: () => run(() => patch({ active: true })) }, 'Turn on')));
}

function companiesView() {
  const sum = (k) => state.companies.reduce((n, c) => n + c[k], 0);
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Companies'), h('button', { class: 'btn primary', onclick: () => inviteDialog() }, 'New invite code')),
    h('div', { class: 'stats' }, [['Companies', state.companies.length], ['People', state.users.length], ['Reads this month', sum('readsThisMonth')], ['Failed this month', sum('failedThisMonth')]]
      .map(([k, v]) => h('div', { class: 'card' }, h('span', { class: 'muted small' }, k), h('b', {}, String(v))))),
    ...state.companies.map(companyRow),
  ];
}

function invitesView() {
  const status = (i) => (i.revokedAt ? ['Cancelled', ''] : i.uses >= i.maxUses ? ['Used up', ''] : new Date(i.expiresAt) < new Date() ? ['Expired', ''] : ['Active', 'ok']);
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Invite codes'), h('button', { class: 'btn primary', onclick: () => inviteDialog() }, 'New invite code')),
    h('div', { class: 'card scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Ends in', 'Company', 'Used', 'Works until', 'Status', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, state.invites.length ? state.invites.map((i) => {
        const [word, kind] = status(i);
        return h('tr', {}, h('td', {}, h('code', {}, i.hint)), h('td', {}, i.company ?? 'New company'), h('td', {}, `${i.uses} of ${i.maxUses}`), h('td', {}, date(i.expiresAt)), h('td', {}, chip(word, kind)),
          h('td', {}, word === 'Active' && h('button', { class: 'btn sm', onclick: () => confirmThen('Cancel this code?', 'Nobody else can sign up with it. People who already did keep their accounts.', 'Cancel code', () => api('/api/admin/invites', 'PATCH', { id: i.id })) }, 'Cancel')));
      }) : h('tr', {}, h('td', { colSpan: 6, class: 'muted' }, 'No codes yet.')))))];
}

function loginView() {
  const email = h('input', { type: 'email', autocomplete: 'username', required: true });
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  return h('div', { class: 'card login' }, h('img', { src: '/genie-lockup.svg', alt: 'genie', height: 44 }), h('h1', { style: 'margin-top:14px' }, 'Admin portal'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault(); state.error = '';
      try {
        const r = await api('/api/auth/login', 'POST', { email: email.value, password: password.value });
        if (r.user.role !== 'genie_admin') throw new Error('This portal is for Galamane staff. Use the Genie extension instead.');
        sessionStorage.setItem(TOKEN, r.token);
        await load();
      } catch (x) { sessionStorage.removeItem(TOKEN); state.user = null; state.error = x.message; }
      render();
    } }, state.error && h('div', { class: 'error', role: 'alert', style: 'margin:0' }, state.error),
    h('label', {}, 'Email', email), h('label', {}, 'Password', password), h('button', { class: 'btn primary' }, 'Sign in')));
}

function render() {
  if (!state.user) return app.replaceChildren(loginView());
  const tab = (id, text) => h('button', { class: 'btn tab', 'aria-current': state.tab === id ? 'page' : null, onclick: () => { state.tab = id; state.error = ''; render(); } }, text);
  app.replaceChildren(
    h('header', { class: 'bar' }, h('img', { src: '/genie-lockup.svg', alt: 'genie', height: 32 }), h('nav', { class: 'tabs' }, tab('companies', 'Companies'), tab('invites', 'Invite codes')),
      h('span', { class: 'who' }, 'Admin'), h('button', { class: 'btn sm', onclick: passwordDialog }, 'Change password'), h('button', { class: 'btn sm', onclick: () => run(async () => {}) }, 'Refresh'), h('button', { class: 'btn sm', onclick: signOut }, 'Log out')),
    h('main', { class: 'wrap' }, state.error && h('div', { class: 'error', role: 'alert' }, state.error), state.tab === 'companies' ? companiesView() : invitesView()));
}

if (sessionStorage.getItem(TOKEN)) await load().catch((e) => { state.error = e.message; });
render();
