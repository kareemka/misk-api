# Misk API · واجهة مسك الخلفية

NestJS 11 + PostgreSQL (قاعدة البيانات `misk`) + Redis.

## التشغيل محلياً (بدون Docker)

يحتاج Node 22 و PostgreSQL و Redis مثبتين على الجهاز (مثلاً عبر Homebrew:
`brew install postgresql@17 redis && brew services start postgresql@17 redis`).
`npm run db:setup` ينشئ المستخدم وقاعدة البيانات `misk` من ملف `.env` ويتأكد إن Redis شغال.

```bash
cd misk_backend
npm install
npm run db:setup              # مرة وحدة: ينشئ المستخدم وقاعدة misk
npm run limits:reset          # (للتطوير) يصفّر حدود الطلبات وكولداون الرموز
npm run dev                   # يشغّل Redis والباك اند معاً (أو npm run start:dev للباك اند فقط)
npm run start:dev             # أول تشغيل ينشئ الجداول (DB_SYNCHRONIZE=true)
npm run seed                  # بنافذة ثانية: الخدمات والأسعار + حساب المديرة (ADMIN_PHONE)
```

- الـ API: `http://localhost:3000/api/v1`
- التوثيق التفاعلي (Swagger): `http://localhost:3000/docs`
- فحص الصحة: `GET /api/v1/health`
- إيقاف الخدمات: `brew services stop postgresql@17 redis`

## البنية

```
src/
├── config/            إعدادات مُتحقق منها عند الإقلاع
├── database/          TypeORM، تسمية snake_case، migrations، seed
├── redis/             RedisService (كاش، عدّادات، أقفال)
├── common/            guards (JWT + الأدوار)، decorators، فلتر أخطاء موحّد، أدوات
└── modules/
    ├── auth/          OTP بالهاتف، JWT، تسجيل الزبونة والخبيرة
    ├── users/         الملف الشخصي /users/me
    ├── experts/       ملفات الخبيرات، الإتاحة، القائمة العامة
    ├── catalog/       الأقسام والخدمات (مكاشة في Redis)
    ├── bookings/      الحجوزات ودورة حالتها
    ├── admin/         إحصائيات اللوحة ومراجعة طلبات الخبيرات
    └── health/
```

## تسجيل الدخول والتسجيل

| الخطوة | Endpoint |
| --- | --- |
| طلب رمز | `POST /auth/otp/request` `{ phone }` |
| تأكيد الرمز | `POST /auth/otp/verify` `{ phone, code }` |
| رقم مسجل | ← `{ isNewUser: false, accessToken, refreshToken, user }` |
| رقم جديد | ← `{ isNewUser: true, registrationToken }` |
| تسجيل زبونة | `POST /auth/register/customer` |
| تسجيل خبيرة | `POST /auth/register/expert` ← حالة الملف `pending` لحين موافقة الإدارة |
| تجديد الجلسة | `POST /auth/refresh` (الـ refresh token يُستبدل كل مرة) |
| خروج | `POST /auth/logout` · `POST /auth/logout-all` |

في وضع التطوير (`OTP_DEV_MODE=true`) يرجع الرمز في الاستجابة `devCode` ويُطبع في السجل.
لربط مزوّد SMS حقيقي: نفّذي كلاس يرث `SmsSender` وبدّليه في `auth.module.ts`.

## استخدام Redis

| المفتاح | الاستخدام |
| --- | --- |
| `auth:otp:*` | رموز التحقق (مشفّرة)، مهلة إعادة الإرسال، حد الطلبات بالساعة |
| `auth:refresh:{userId}:{jti}` | جلسات الدخول (إلغاء فوري، كشف إعادة الاستخدام) |
| `catalog:categories` | كاش قائمة الخدمات (١٠ دقائق) |
| `stats:dashboard` | كاش إحصائيات اللوحة (دقيقة) |
| `seq:booking` | تسلسل أرقام الحجوزات `MK-20001…` |
| `lock:expert:*` | قفل قصير يمنع حجز نفس الموعد مرتين |

كل المفاتيح تبدأ بـ `misk:`.

## دورة حالة الحجز

```
pending ──قبول الخبيرة──▶ confirmed ──بدأت──▶ in_progress ──انتهت──▶ completed ──▶ تقييم
   │  └─اعتذار──▶ rejected        │
   └──────إلغاء الزبونة───────────┴──▶ cancelled
```

رقم هاتف الطرف الآخر يظهر فقط بعد تأكيد الحجز.

## الحماية

| الطبقة | التفاصيل |
| --- | --- |
| JWT | سر منفصل لكل نوع (access / refresh / registration)، خوارزمية `HS256` مثبّتة، `issuer` و`audience` يُتحقق منهما |
| إلغاء فوري | كل توكن يحمل `ver` (tokenVersion). «الخروج من كل الأجهزة» أو إيقاف الحساب يرفع النسخة فتُرفض كل التوكنات القديمة فوراً (الحالة مخزنة في Redis) |
| Refresh | يُستخدم مرة وحدة ويُبدّل، وإعادة استخدامه تُعتبر سرقة فتُلغى كل جلسات المستخدمة |
| الأدوار | `JwtAuthGuard` + `RolesGuard` عامّان على كل المسارات؛ المسارات العامة مُعلّمة `@Public()` صراحةً |
| OTP | مخزّن مشفّراً (SHA-256)، ٥ محاولات، مهلة إعادة إرسال، ٥ رسائل بالساعة كحد أقصى |
| Rate limit | عدادات `@nestjs/throttler` في Redis (تعمل عبر عدة نسخ من الخادم) |
| HTTP | Helmet، حد ١٠٠KB للطلب، `trust proxy`، CORS محدد، `whitelist` + `forbidNonWhitelisted` |
| البحث | مدخلات LIKE تُهرَّب (`escapeLike`) وكل الاستعلامات بـ parameters |
| سجل التدقيق | كل إجراء إداري (قبول/رفض/إيقاف/حظر/إلغاء/إسناد) يُسجّل في `audit_logs` مع المنفّذ والـ IP |
| الخصوصية | رقم الهاتف لا يظهر للطرف الآخر إلا بعد تأكيد الحجز، و`tokenVersion` و`nationalIdNumber` لا يُرسلان أبداً |

## مسارات الإدارة (`/admin/*`, دور admin فقط)

`GET stats` · `GET experts?status=&q=` · `PATCH experts/:id/approve|reject|suspend` ·
`GET customers?status=&q=` · `PATCH users/:id/block|unblock` ·
`GET bookings?status=&q=` · `PATCH bookings/:id/assign|cancel`

## الإنتاج

1. `DB_SYNCHRONIZE=false`
2. `npm run migration:generate --name=init` ثم `npm run migration:run`
3. أسرار JWT عشوائية (٣٢ حرفاً فأكثر) و`OTP_DEV_MODE=false`
4. `CORS_ORIGINS` بالنطاقات الحقيقية


## دخول الإدارة (لوحة التحكم)
- الدخول برقم الهاتف + رمز (كلمة سر) بدون إرسال رمز تحقق. الحسابات بجدول `admins`.
- `npm run seed` ينشئ أول أدمن من `ADMIN_PHONE` و`ADMIN_PASSWORD` بملف `.env`.
- إنشاء أدمن أو تغيير رمزه: `npm run admin:create -- 07700000000 "الاسم" "الرمز-8-أحرف-على-الأقل"`
- الحماية: تشفير scrypt، قفل 15 دقيقة بعد 5 محاولات خاطئة، وتحديد معدل الطلبات.

## التتبع المباشر (WebSocket)

- المسار: `ws://<host>:3000/ws` (بدون البريفكس). أول رسالة لازم تكون `{"t":"auth","token":"<accessToken>"}`.
- السيرفر يدفع: `booking` (تغيّر حالة), `offers` (طلب جديد للخبيرة), `loc` (موقع الخبيرة), `snap` (آخر موقع عند الاشتراك).
- التطبيق يرسل: `sub`/`unsub` (متابعة حجز) و`loc` (الخبيرة فقط وهي بالطريق).
- بعد `npm install` (يضيف حزمة `ws`).
- مراحل الحجز: `pending → confirmed → on_the_way → arrived → in_progress → completed`.

## الإشعارات (Firebase Cloud Messaging)

تصل الإشعارات والتطبيق مفتوحاً أو بالخلفية أو مغلقاً: عند وصول طلب جديد لخبيرة، وعند تغيّر حالة الحجز للزبونة.

1. Firebase console ← Project settings ← **Service accounts** ← *Generate new private key*.
2. احفظي الملف خارج git، مثلاً `secrets/firebase-admin.json` (المجلد `secrets/` ضيفيه إلى `.gitignore`).
3. في `.env`: `FIREBASE_SERVICE_ACCOUNT_PATH=./secrets/firebase-admin.json` ثم أعيدي تشغيل الخادم.

بدون الملف يبقى كل شيء يشتغل وتتعطل الإشعارات فقط (تحذير بالـ log).
المسارات: `POST /devices` و `POST /devices/unregister`.


## Security checklist

- All settings come from `.env` (git-ignored). `.env.example` only has placeholders.
- With `NODE_ENV=production` the server **refuses to start** when: `DB_SYNCHRONIZE`/`OTP_DEV_MODE` are on,
  `OTP_LOGIN_ENABLED=false`, `CORS_ORIGINS` is `*`, the database password is a known default, a JWT secret still
  looks like a placeholder, `ADMIN_PASSWORD` is shorter than 6 characters, or WAHA is not on https
  (`src/config/env.validation.ts`). The three JWT secrets must always differ.
- Put the API behind HTTPS (reverse proxy). The Firebase service-account file and any keys stay outside git (`secrets/`).
- Sign-in, registration, token refresh and chat sending are rate-limited per client.
