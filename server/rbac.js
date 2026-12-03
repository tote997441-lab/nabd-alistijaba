// نموذج الصلاحيات: أقل قدر لازم من الصلاحيات، مرتبط بالمستخدم والقطاع والمركز والفرقة والقسم.
// تُطبّق هذه الدوال على الخادم في كل واجهة API وعند تصفية البيانات قبل إرسالها، وليس على إخفاء الأزرار فقط.

export const PERMISSIONS = {
  'dashboard.public': 'مشاهدة المؤشر العام ولوحة المقارنة المجمّعة',
  'team.view': 'مشاهدة تفاصيل أداء الفرق ضمن النطاق',
  'incident.view': 'مشاهدة البلاغات ومراحلها ضمن النطاق',
  'incident.location.exact': 'مشاهدة الموقع الدقيق للبلاغ',
  'incident.location.approx': 'مشاهدة موقع تقريبي للبلاغ (≈ 1 كم)',
  'incident.correct': 'تسجيل تصحيح موثق لتوقيت (دون حذف الأصل)',
  'map.view': 'مشاهدة خريطة البلاغات',
  'delay.create': 'تسجيل ملاحظة تأخير',
  'delay.view': 'مشاهدة ملاحظات التأخير ضمن النطاق',
  'delay.review': 'مراجعة ملاحظات التأخير والرد عليها',
  'teamnote.write': 'تسجيل ملاحظات وتوجيهات المشرف الخاصة على الفرق',
  'teamnote.view': 'مشاهدة ملاحظات المشرف الخاصة',
  'opsnote.write': 'تسجيل ملاحظة تشغيلية',
  'forecast.view': 'مشاهدة توقعات الذروة',
  'alert.view': 'مشاهدة التنبيهات ضمن النطاق',
  'alert.ack': 'الإقرار بالاطلاع وتسجيل الإجراء',
  'alert.escalate': 'تصعيد التنبيه',
  'followup.assign': 'تكليف قطاع بمتابعة إجراء',
  'adminnote.write': 'تسجيل ملاحظة إدارية',
  'followup.respond': 'الرد على تكليفات المتابعة الموجهة للقطاع',
  'maintenance.create': 'رفع طلب صيانة',
  'maintenance.view': 'متابعة طلبات الصيانة ضمن النطاق',
  'maintenance.manage': 'إدارة طلبات الصيانة المسندة (تعيين، حالة، إنجاز)',
  'supply.create': 'رفع طلب تموين طبي',
  'supply.view': 'متابعة طلبات التموين ضمن النطاق',
  'supply.manage': 'إدارة طلبات التموين (تجهيز، صرف، تسليم)',
  'inventory.view': 'مشاهدة المخزون',
  'inventory.manage': 'تحديث المخزون',
  'data.import': 'رفع ملفات البيانات واعتمادها',
  'export.kpi': 'تصدير المؤشرات المجمّعة',
  'settings.targets': 'ضبط المستهدفات والأوزان والعتبات',
  'settings.targets.sector': 'ضبط مستهدفات القطاع (ضمن نطاق القطاع فقط)',
  'insights.view': 'تحليل المشاكل المتكررة من ملاحظات البلاغات (ضمن النطاق)',
  'reports.executive': 'التقرير التنفيذي للمدراء (ضمن النطاق)',
  'settings.structure': 'إدارة القطاعات والمراكز والفرق',
  'structure.sector': 'إضافة وتعديل مراكز وفرق القطاع (ضمن قطاعه فقط)',
  'settings.policy': 'إدارة سياسات الخصوصية والاحتفاظ والتصدير والجلسات',
  'users.manage': 'إدارة المستخدمين والأدوار',
  'integrations.manage': 'إدارة التكاملات ومفاتيح الربط',
  'audit.view': 'مشاهدة سجل التدقيق',
  'delegation.manage': 'تسجيل التفويضات الموثقة المؤقتة',
};

// scope: team | sector | all | department | none
export const ROLES = {
  paramedic: {
    label: 'المسعف / الفرقة',
    scope: 'team',
    perms: ['dashboard.public', 'team.view', 'incident.view', 'incident.location.approx',
      'delay.create', 'delay.view', 'maintenance.create', 'maintenance.view', 'supply.create', 'supply.view'],
  },
  sector_supervisor: {
    label: 'مشرف القطاع / المدير المباشر',
    scope: 'sector',
    perms: ['dashboard.public', 'team.view', 'incident.view', 'incident.location.exact', 'incident.correct',
      'map.view', 'delay.create', 'delay.view', 'delay.review', 'teamnote.write', 'teamnote.view',
      'forecast.view', 'alert.view', 'alert.ack', 'followup.respond', 'maintenance.view', 'supply.view',
      'inventory.view', 'data.import', 'export.kpi', 'settings.targets.sector', 'insights.view', 'reports.executive', 'structure.sector'],
  },
  operations_control: {
    label: 'التحكم العملياتي',
    scope: 'all',
    perms: ['dashboard.public', 'team.view', 'incident.view', 'incident.location.exact', 'map.view',
      'delay.view', 'opsnote.write', 'forecast.view', 'alert.view', 'alert.ack', 'alert.escalate', 'data.import', 'insights.view', 'reports.executive'],
  },
  sectors_manager: {
    label: 'مدير القطاعات',
    scope: 'all',
    perms: ['dashboard.public', 'team.view', 'incident.view', 'incident.location.approx', 'map.view',
      'delay.view', 'teamnote.view', 'forecast.view', 'alert.view', 'alert.ack', 'followup.assign',
      'adminnote.write', 'maintenance.view', 'supply.view', 'inventory.view', 'data.import',
      'export.kpi', 'settings.targets', 'insights.view', 'reports.executive'],
  },
  maintenance_officer: {
    label: 'مسؤول الصيانة',
    scope: 'department',
    perms: ['dashboard.public', 'maintenance.manage'],
  },
  supply_officer: {
    label: 'مسؤول التموين الطبي',
    scope: 'department',
    perms: ['dashboard.public', 'supply.manage', 'inventory.view', 'inventory.manage'],
  },
  sysadmin: {
    label: 'مدير النظام / تقنية المعلومات',
    scope: 'none',
    perms: ['dashboard.public', 'settings.targets', 'settings.structure', 'settings.policy',
      'users.manage', 'integrations.manage', 'audit.view', 'delegation.manage'],
  },
};

export class ForbiddenError extends Error {
  constructor(msg = 'غير مصرح') { super(msg); this.status = 403; }
}

function activeDelegations(user, delegations, now = Date.now()) {
  return (delegations || []).filter(d => d.userId === user.id && !d.revokedAt
    && new Date(d.startsAt).getTime() <= now && new Date(d.expiresAt).getTime() > now);
}

export function effectivePermissions(user, delegations) {
  const role = ROLES[user.role];
  const set = new Set(role ? role.perms : []);
  for (const d of activeDelegations(user, delegations)) d.perms.forEach(p => set.add(p));
  return set;
}

export function can(user, perm, delegations) {
  if (!user || !user.active) return false;
  return effectivePermissions(user, delegations).has(perm);
}

export function assertCan(user, perm, delegations) {
  if (!can(user, perm, delegations)) throw new ForbiddenError(`غير مصرح: ${PERMISSIONS[perm] || perm}`);
}

// هل السجل (يحمل sectorId/centerId/teamId) ضمن نطاق المستخدم لصلاحية معينة؟
export function inScope(user, rec, delegations, perm) {
  if (!user || !rec) return false;
  // التفويض الموثق قد يمنح نطاقًا محددًا لصلاحية محددة
  for (const d of activeDelegations(user, delegations)) {
    if (perm && !d.perms.includes(perm)) continue;
    if (d.scope === 'all') return true;
    if (d.scope === 'sector' && rec.sectorId === d.sectorId) return true;
  }
  const role = ROLES[user.role];
  if (!role) return false;
  switch (role.scope) {
    case 'all': return true;
    case 'sector':
      return rec.sectorId === user.sectorId && (!user.centerId || !rec.centerId || rec.centerId === user.centerId);
    case 'team':
      return !!user.teamId && rec.teamId === user.teamId;
    default:
      return false;
  }
}

export function scopeLabel(user, structure) {
  const role = ROLES[user.role];
  if (!role) return '';
  const s = structure.sectors.find(x => x.id === user.sectorId);
  const c = structure.centers.find(x => x.id === user.centerId);
  const t = structure.teams.find(x => x.id === user.teamId);
  switch (role.scope) {
    case 'all': return 'جميع القطاعات';
    case 'sector': return [s?.name, c?.name].filter(Boolean).join(' / ') || '—';
    case 'team': return [s?.name, c?.name, t?.name].filter(Boolean).join(' / ');
    case 'department': return user.department ? `قسم: ${user.department}` : '—';
    default: return 'إدارة النظام (دون اطلاع على البيانات الحساسة)';
  }
}

// تقليل دقة الموقع بحسب الدور
export function locationFor(user, loc, delegations) {
  if (!loc) return null;
  if (can(user, 'incident.location.exact', delegations)) return { lat: loc.lat, lng: loc.lng, precision: 'exact' };
  if (can(user, 'incident.location.approx', delegations)) {
    return { lat: Math.round(loc.lat * 100) / 100, lng: Math.round(loc.lng * 100) / 100, precision: 'approx' };
  }
  return null;
}
