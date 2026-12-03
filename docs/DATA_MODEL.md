# نموذج البيانات

المخزن الحالي (`server/store.js`) يحفظ المجموعات التالية. في وضع التشغيل تُحفظ في ملف واحد مشفّر AES‑256‑GCM (`data/production-store.enc`)، وفي وضع العرض تبقى في الذاكرة فقط. الطبقة مصممة لتُستبدل بقاعدة بيانات مؤسسية (PostgreSQL مثلًا) بالحقول نفسها.

## الهيكل التنظيمي
| المجموعة | الحقول الأساسية |
|---|---|
| `sectors` | `id`، `code` (NJ/SH/HB/YD)، `name`، `center` (إحداثيات مركز العرض على الخريطة) |
| `centers` | `id`، `code`، `sectorId`، `name`، `lat`/`lng`، `active` |
| `teams` | `id`، `code`، `sectorId`، `centerId`، `name`، `vehicle`، `active`، `status` (متاحة/في مهمة/خارج الخدمة) |
| `users` | `id`، `username`، `name`، `role`، `sectorId`، `centerId`، `teamId`، `department`، `passwordHash` (scrypt)، `active`، `lastLoginAt` |
| `delegations` | `userId`، `perms[]`، `scope` (sector/all)، `sectorId`، `startsAt`، `expiresAt`، `reason`، `reference`، `grantedBy`، `revokedAt` |

## البلاغ (`incidents`)
لا يحتوي البلاغ أي معرّف شخصي للمريض: لا اسم، ولا هوية، ولا جوال، ولا تشخيص.

| الحقل | الوصف |
|---|---|
| `ref` | مرجع البلاغ (في العرض: `DEMO-xxxxx`) |
| `patientRef` | مرجع مريض غير معرّف يولّده النظام (`PR-xxxxxx`)، لا يمكن ربطه بهوية |
| `sectorId`، `centerId`، `teamId` | الربط بالهيكل |
| `type` | `medical`، `trauma`، `rta`، `cardiac`، `transfer` (قائمة قابلة للضبط) |
| `priority` | P1 / P2 / P3 |
| `status` | حالة البلاغ (مكتمل أو جارٍ، أو `cancelled` سحب الفرقة/إلغاء، أو `rejected`) |
| `cancelReason` | سبب السحب أو الإلغاء أو الرفض (نص قصير تُحذف منه الأرقام الطويلة) |
| `incidentNo` | رقم البلاغ الأصلي (يجمع الفرق المرسلة للبلاغ نفسه؛ يُعدّ به البلاغ الفريد في التقرير) |
| `incidentLabel` | وصف ترميز البلاغ كما ورد في الملف (يُستخدم إن لم يكن الترميز في الكتالوج) |
| `times` | التوقيتات التسعة (انظر أدناه) |
| `distanceKm`، `road` | المسافة وظروف الطريق (`normal`، `congested`، `unpaved`، `weather`)، وتُستخدم في المقارنة العادلة |
| `hospitalWaitMin` | انتظار المستشفى خارج سيطرة الفرقة |
| `teamReadiness` | `at_center` أو `returning` (هل كانت الفرقة في المركز عند الترحيل) |
| `location` | `{lat, lng}`. يُقرَّب إلى ≈ 1 كم لمن لا يملك صلاحية الموقع الدقيق |
| `transported`، `hospitalName` | هل نُقل المريض، وجهة التسليم |
| `source`، `batchId` | مصدر السجل (عرض، رفع ملف، تكامل) ودفعة الرفع |
| `demo` | `true` لبيانات العرض. وضع التشغيل يرفض أي سجل يحملها |

### التوقيتات التسعة ومراحل الدورة
| # | الحدث (`times.*`) | المرحلة المحسوبة | من ← إلى |
|---|---|---|---|
| 1 | `received_at` استلام البلاغ | — | — |
| 2 | `dispatched_at` الترحيل | `dispatch` زمن المعالجة والترحيل | 1 ← 2 |
| 3 | `ack_at` قبول الفرقة | `ack` زمن القبول | 2 ← 3 |
| 4 | `departed_at` التحرك | `departure` زمن التحرك | 3 ← 4 |
| 5 | `on_scene_at` الوصول للموقع | `travel` زمن الطريق | 4 ← 5 |
| 5أ | `patient_contact_at` مباشرة الحالة | `contact` زمن المباشرة | 5 ← 5أ |
| 6 | `left_scene_at` مغادرة الموقع | `scene` زمن الموقع | 5 ← 6 |
| 7 | `at_hospital_at` الوصول للمستشفى | `transport` زمن النقل | 6 ← 7 |
| 8 | `handover_at` التسليم | `handover` زمن التسليم | 7 ← 8 |
| 9 | `available_at` الجاهزية | `turnaround` العودة للجاهزية | 8 ← 9 |
| — | — | `response` زمن الاستجابة الكلي | 1 ← 5 |
| — | `closed_at` إغلاق المهمة في النظام | — (لا يدخل في فحص التسلسل) | — |

### ملف تصدير نظام الترحيل (`server/dispatch-export.js`)
يُتعرف عليه من عناوينه (رقم البلاغ، الفرقة، وقت الارسال/التحرك). التحويل: تاريخ البلاغ ← `received_at`، وقت الارسال ← `dispatched_at`، القبول / الرفض ← `ack_at`، التحرك ← `departed_at`، الوصول ← `on_scene_at`، المباشرة ← `patient_contact_at`، المغادرة ← `left_scene_at`، الإغلاق ← `closed_at`؛ «نوع البلاغ» = رقم الترميز + الوصف؛ «الحالة» إغلاق المهمة/سحب الفريق ← `status`؛ سبب الالغاء/الرفض ← `cancelReason`. التواريخ بصيغة شهر/يوم/سنة مع ص/م (ويُكتشف يوم/شهر إن ظهر يوم > 12). القطاع والمركز يُستنتجان من الفرقة المسجلة في الهيكل. المرجع = الشهر + رقم البلاغ + الفرقة + وقت الإرسال (الرقم يتكرر بين الأشهر، وقد تُرسل الفرقة نفسها مرتين). **لا يُنقل عمود «مرحل الفرقة» (اسم الموظف) ولا «نوع الفرقة».**

## التصحيحات (`corrections`)
طبقة فوق البلاغ: `incidentId`، `event`، `from`، `to`، `reason`، `reference`، `byId`، `at`. التوقيت الأصلي لا يُعدَّل أبدًا. تُحسب المؤشرات من التوقيت الفعّال (آخر تصحيح معتمد، أو الأصل)، ويظهر كلاهما في شاشة البلاغ.

## ملاحظات التأخير (`delayNotes`)
`incidentId`، `incidentRef`، `patientRef` (غير معرّف)، `teamId`/`centerId`/`sectorId`، `stage` (إحدى المراحل)، `reason` (من القائمة المعيارية: بعد المسافة، ازدحام، انتظار مستشفى، تعطل مركبة، ضعف اتصال، صعوبة تحديد العنوان، ظروف جوية أو طريق، سبب آخر)، `text`، `status` (`new` جديدة، `in_review` قيد المراجعة، `resolved` تمت المعالجة، `needs_followup` تحتاج متابعة)، `replies[]` (رد المشرف والإجراء)، `revisions[]` (كل تعديل يُحفظ بقيمته السابقة، ولا حذف)، `createdBy`، `createdByRole`، `createdAt`.

## الملاحظات والتكليفات
- `teamNotes`: ملاحظات المشرف الخاصة عن فرقة (`guidance`، `commendation`، `concern`). لا تظهر للفرق ولا في المؤشر العام.
- `opsNotes`: ملاحظات القطاع، `kind` إما `operational` (التحكم العملياتي) أو `administrative` (مدير القطاعات).
- `followups`: تكليف من مدير القطاعات لقطاع: `title`، `details`، `dueAt`، `status`، `responses[]`، `alertId` (اختياري).

## التنبؤ والتنبيهات
- `alerts`: `sectorId`، `level` (`watch`، `high`، `critical`)، `forecast` (نسخة مختصرة من التوقع وقت الإنشاء)، `recipients[]` (`userId`، `sentAt`، `receivedAt`، `viewedAt`)، `actions[]`، `escalations[]`، `status` (`open`، `acknowledged`، `escalated`، `closed`)، `outcome` (`actual`، `predicted`، `withinInterval`، `errorPct`، `evaluatedAt`).
- `forecastLog`: لقطة دورية من كل توقع لأغراض المراجعة.

## الصيانة والتموين
- `maintenance`: `teamId`/`centerId`/`sectorId`، `asset`، `department` (قسم الصيانة المختص)، `faultType`، `description`، `priority` (`high`، `medium`، `low`)، `attachment` (صورة اختيارية إن سمحت السياسة، مع حد للحجم)، `assignee`، `status`، `history[]`، `completion` (ملاحظة الإنجاز وتأكيد «انتهت المشكلة»).
  مسار الحالات: `new` ← `received` ← `in_progress` ⇄ `waiting_part` ← `done`، أو `failed` (تعذر الإنجاز) من أي مرحلة مفتوحة.
- `supply`: `teamId`، `itemId`، `itemName`، `unit`، `quantity`، `priority`، `reason`، `status`، `dispensedQty`، `deliveredAt`، `history[]`.
  مسار الحالات: `new` ← `received` ← `preparing` ← `delivered`، أو `unavailable` (تعذر التوفير). عند التسليم يُخصم المصروف من المخزون.
- `inventory`: `name`، `unit`، `stock`، `reorderLevel` (حد إعادة الطلب)، `updatedAt`.

## الرفع والتكامل والتدقيق
- `importBatches`: `filename`، `source`، `uploadedBy`، `status` (`pending`، `approved`، `rejected`)، `summary`، `issues[]`، `rows[]`.
- `integrations`: `id`، `name`، `direction`، `endpoint`، `approvals` (`owner`، `it`، `cybersecurity`)، `status`، `apiKeyHash` (SHA‑256 فقط)، `keyPrefix`.
- `notifications`: إشعارات داخل التطبيق (`userId`، `title`، `link`، `readAt`).
- `audit`: `at`، `actorId`، `actorRole`، `action`، `target`، `details`، `ip`، `prev`، `hash`. سلسلة تجزئة: يُتحقق منها في «الإدارة ← سجل التدقيق»، وأي تعديل أو حذف لسجل سابق يكسر السلسلة.

## الإعدادات (`settings`)
`targets` (مستهدف كل مرحلة حسب الأولوية، مع تجاوز اختياري حسب نوع البلاغ، و`bySector` مستهدفات خاصة بكل قطاع يضبطها مشرفه مع `bySectorMeta` لمن عدّلها ومتى ولماذا، و`allowSectorOverrides` لإيقافها من مدير القطاعات)، `weights`، `minIncidents`، `forecast` (العتبات والسعة)، `sla` (الصيانة والتموين)، `policy` (الجلسات، والاحتفاظ، والتصدير، والمرفقات، وقنوات الإشعار)، `approvalStatus`، `approvedBy`، `approvedAt`.

## التخزين الدائم
- **PostgreSQL** (عند ضبط `DATABASE_URL`): جدول `nabd_records(collection, id, data bytea, ord, updated_at)` وجدول `nabd_meta(key, data, updated_at)` للإعدادات والبيانات الوصفية. عمود `data` مشفّر بـ AES‑256‑GCM لكل سجل على حدة، فلا يظهر أي محتوى نصي في القاعدة أو نسخها الاحتياطية. الحفظ تزايدي داخل معاملة واحدة: السجلات الجديدة والمعدّلة والمحذوفة فقط. ترتيب الإدراج (`ord`) يحفظ تسلسل سجل التدقيق.
- **الملف المشفّر** (بدون `DATABASE_URL`): المخزن كاملًا في `data/production-store.enc`. مناسب للتجربة فقط.
- عند التشغيل تُحمّل البيانات في الذاكرة لحساب المؤشرات بسرعة. سنة كاملة من بلاغات 100 فرقة (نحو 80 ألف بلاغ في بيانات العرض) تُحسب في أقل من ثانيتين.

## الترميز والملاحظات
- في البلاغ: `incidentCode` (ترميز البلاغ)، و`noteCodes` (قائمة ترميز الملاحظات)، و`noteText` (نص ملاحظة حتى 300 حرف، تُحذف منه أي أرقام من 7 خانات فأكثر عند الرفع). كل ترميز ملاحظة يُضاف أيضًا إلى `delayReasons` بمرحلته وتصنيفه وحقل `code`.
- في الإعدادات: `incidentCodes` = `[{ code, label, type, priority, targets: { response, … }, active }]`، و`noteCodes` = `[{ code, label, stage, reason, owner, active }]`، و`insights.repeatThreshold`، و`codesMeta` (آخر من عدّل ومتى ولماذا). القائمتان فارغتان في وضع التشغيل حتى تدخلهما الجهة.
- أعمدة الرفع الجديدة: `incident_code`، و`note_code` (عدة ترميزات تُفصل بـ `|`)، و`notes`. الأولوية تُستنتج من الترميز إن تُركت فارغة.
