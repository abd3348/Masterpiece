# Campus Mate → Figma

هذا المجلد يحوّل واجهة الموقع الحقيقية إلى Figma كطبقات قابلة للتعديل، وليس كصور. كل نص طبقة نص، وكل زر Component، والهيدر Component له Variant لكل صفحة. الأزرار والروابط موصولة كـ Prototype، فتنتقل بين الشاشات تمامًا كما في الموقع.

## المحتوى

```text
Figma/
  plugin/                      إضافة Figma (manifest.json · code.js · ui.html)
  imports/
    individual-cycle.json      دورة الإيجار الفردي: 15 شاشة جاهزة للاستيراد
    reference/                 لقطة من الموقع لكل شاشة، للمقارنة
  capture/
    capture-dom.js             يقرأ الصفحة المعروضة ويحوّلها إلى طبقات
    capture_flow.py            يمشي الرحلة في Chrome ويكتب ملف الاستيراد
    flows/individual.json      تعريف خطوات الدورة الفردية
```

## الاستيراد (مرة واحدة)

1. افتح **Figma Desktop** وافتح ملف التصميم (أو أنشئ ملفًا جديدًا).
2. من القائمة: **Plugins → Development → Import plugin from manifest…** واختر `Figma/plugin/manifest.json`.
3. شغّل **Plugins → Development → Campus Mate Importer**.
4. اسحب `Figma/imports/individual-cycle.json` إلى نافذة الإضافة، ثم اضغط **Import into this file**.
5. انتظر رسالة **Done**. ستجد صفحتين:
   - `Components · Individual rental cycle`: الأزرار والشارات (مع خاصية Label للنص)، والهيدر والفوتر كـ Component Sets.
   - `Screens · Individual rental cycle`: الشاشات بالترتيب.
6. اضغط **Present ▶** واختر Flow:
   - **Individual cycle · full journey**: من الصفحة الرئيسية حتى تقارير الحالة.
   - **Landlord review**: المالك يفتح الطلب ويوافق عليه.
   - **After approval · move-in**: من قبول الطلب حتى الإيجار النشط.

خطوط الموقع **DM Sans** و**Playfair Display** موجودة في Figma. صور العقارات من Unsplash تُحمّل وقت الاستيراد، فيلزم اتصال بالإنترنت.

## رحلة الإيجار الفردي

| # | الشاشة | الضغطة التي تنقلك |
| --- | --- | --- |
| 01 | Home (guest) | Log in |
| 02 | Log in | Sign in |
| 03 | Tenant home | Apartment #124 |
| 04 | Apartment #124 | Request to rent |
| 05 | Request to rent (alone) | Send rental request |
| 06 | Request sent | زر برتقالي «Prototype · continue as landlord» (للعرض فقط) |
| 07 | Landlord · rental requests | View details |
| 08 | Landlord · review request | Approve application & these terms |
| 09 | Request accepted | Continue |
| 10 | Agreement | Accept sample agreement & inspect |
| 11 | First-look inspection | Save checklist & confirm arrangement |
| 12 | Confirm arrangement | Confirm arrangement & continue |
| 13 | Confirmed · waiting for keys | Confirm move-in |
| 14 | Active rental | Condition reports |
| 15 | Condition reports | — |

روابط القائمة (Home, Requests, Rentals & arrangements…) موصولة أيضًا بالشاشة المناسبة داخل الرحلة. الزر البرتقالي في الشاشة 06 ليس جزءًا من الموقع؛ وُضع لأن الانتقال للمالك يحتاج تسجيل دخول بحساب آخر. يمكنك حذفه.

## ملاحظات على الدقة

- القسم الأول في الصفحة الرئيسية متحرك مع التمرير (Scroll story). في Figma يظهر بحالته الأولى، وأُزيلت مسافة التمرير الفارغة خلفه.
- العناصر الثابتة (الشريط العلوي وزر AI) ثابتة أيضًا في الـ Prototype أثناء التمرير.
- حالات Hover وأنيميشن CSS لا تُنقل؛ الشاشات تمثل الحالة الظاهرة لحظة الالتقاط.
- البيانات المعروضة من وضع العرض التجريبي (`tenant@campus.test` و`owner@campus.test`).

## إعادة الالتقاط أو إضافة دورة جديدة

يلزم Python 3 مع Playwright وPillow (`pip install playwright pillow` ثم `playwright install chromium`).

```powershell
# من جذر المشروع: شغّل نسخة العرض المستقلة
python -m http.server 8765
# في نافذة ثانية
python Figma/capture/capture_flow.py Figma/capture/flows/individual.json Figma/imports/individual-cycle.json
```

لإضافة دورة أخرى (المالك، الإدارة، الإيجار المشترك…)، انسخ `flows/individual.json` وعدّل الخطوات. كل شاشة فيها:
- `before`: ما يُنفّذ قبل الالتقاط (goto, click, fill, select, check).
- `next`: الزر الذي ينقل للشاشة التالية، ويصبح رابط Prototype.

ثم استورد الملف الناتج بالإضافة نفسها.
