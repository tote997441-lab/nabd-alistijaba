# إعداد Google Maps

شاشة «خريطة البلاغات» تستخدم **Maps JavaScript API** عند ضبط المفتاح. بدونه تعرض خريطة تخطيطية مدمجة (SVG) بالوظائف نفسها: الفلاتر، وعلامات حسب الحالة، ومناطق الضغط، وتفاصيل البلاغ. لا يوجد أي مفتاح داخل الشيفرة أو البيانات التجريبية.

## 1. إنشاء المفتاح (Google Cloud Console)
1. أنشئ مشروعًا مملوكًا للجهة، وفعّل الفوترة عليه.
2. فعّل **Maps JavaScript API** فقط. لا يحتاج التطبيق Geocoding أو Places أو Directions API، لأن روابط الاتجاهات تفتح تطبيق خرائط Google لدى المستخدم.
3. من *APIs & Services ← Credentials* أنشئ مفتاح API، ثم قيّده:
   - **Application restrictions ← Websites (HTTP referrers)**: نطاق التطبيق فقط، مثل `https://nabd.example.gov.sa/*`. لا تضف `*` أو نطاقات عامة.
   - **API restrictions ← Restrict key ← Maps JavaScript API** فقط.
4. اضبط حصصًا يومية (Quotas) وتنبيه ميزانية لمنع إساءة الاستخدام.
5. (اختياري) أنشئ **Map ID** بنمط خريطة مخصص من *Map Management*.

## 2. إعطاء المفتاح للتطبيق
المفتاح يُقرأ من متغيرات البيئة على الخادم:
```
GOOGLE_MAPS_BROWSER_KEY=...
GOOGLE_MAPS_MAP_ID=...        # اختياري
```
- ضعه في مدير الأسرار المؤسسي (Vault، أو Azure Key Vault، أو AWS Secrets Manager…) أو في ملف `.env` على الخادم. الملف مستثنى من git عبر `.gitignore`.
- يُسلَّم المفتاح للمتصفح عبر `GET /api/maps/config` فقط، لمستخدم مسجّل يملك صلاحية `map.view`. لا يُضمَّن في ملفات الواجهة الثابتة.
- مفتاح المتصفح مرئي تقنيًا لمن يستخدم الخريطة (طبيعة Maps JavaScript API)، لذلك **حمايته الفعلية هي قيود النطاق وقيود الواجهات والحصص**. لا تستخدم المفتاح نفسه لأي خدمة خادم.
- عند تدوير المفتاح: حدّث المتغير، ثم أعد تشغيل الخدمة، ثم احذف القديم من Console.

## 3. سياسة أمن المحتوى (CSP)
الخادم يسمح بمصادر Google المطلوبة فقط:
```
script-src 'self' https://maps.googleapis.com https://maps.gstatic.com
img-src    'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com
connect-src 'self' https://*.googleapis.com https://*.gstatic.com
```
إذا وضعت التطبيق خلف وكيل يضيف CSP خاصًا به، فأضف هذه المصادر إليه.

## 4. الخصوصية على الخريطة
- العلامات تعرض نوع البلاغ وأولويته وحالته والفرقة، بلا أي بيانات للمريض.
- الإحداثيات الدقيقة تُرسل فقط لمن يملك `incident.location.exact` (مشرف القطاع والتحكم العملياتي). البقية يحصلون على إحداثيات مقربة إلى منزلتين عشريتين (≈ 1 كم) من الخادم نفسه.
- روابط «فتح في Google Maps» و«الاتجاهات» (`https://www.google.com/maps/dir/?api=1&destination=lat,lng`) تظهر لأصحاب الموقع الدقيق فقط.
- لا تتبع حي لأجهزة الفرق. حالات الفرق ومواقعها تأتي لاحقًا من تكامل AVL المعتمد فقط (انظر [INTEGRATIONS.md](INTEGRATIONS.md)).
