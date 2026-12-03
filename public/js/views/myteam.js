// 3) اللوحة الذاتية للفرقة: تفاصيل الأداء والاتجاه والملاحظات الخاصة بفرقتها + طلباتها.
import { api, esc, emptyState, ago, badge } from '../ui.js';
import { S, can } from '../app.js';
import { teamView } from './drill.js';
import { competitionCard } from './competition.js';

export async function render(root) {
  if (!S.me.teamId) { root.innerHTML = emptyState('حسابك غير مرتبط بفرقة'); return; }
  root.innerHTML = `<div id="tv"></div><div id="comp"></div><div class="grid-2" id="reqs"></div>`;
  await teamView(root.querySelector('#tv'), S.me.teamId, { selfPortal: true });
  competitionCard(root.querySelector('#comp'), { compact: true });
  const [m, s] = await Promise.all([can('maintenance.view') ? api('/api/maintenance') : null, can('supply.view') ? api('/api/supply') : null]);
  const box = (title, href, d) => `<section class="card"><header class="card-h"><h3>${title}</h3><a class="btn sm" href="${href}">عرض / رفع طلب</a></header>
    ${d && d.items.length ? `<ul class="notes">${d.items.slice(0, 5).map(x => `<li><b>${esc(x.id)}</b> — ${esc(x.faultType || x.itemName)} ${badge(x.statusLabel, x.overdue ? 'danger' : '')}<small class="block muted">${ago(x.createdAt)}</small></li>`).join('')}</ul>` : emptyState('لا توجد طلبات')}</section>`;
  root.querySelector('#reqs').innerHTML = box('طلبات الصيانة لفرقتي', '#/maintenance', m) + box('طلبات التموين لفرقتي', '#/supply', s);
}
