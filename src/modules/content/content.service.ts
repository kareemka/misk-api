import { Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { UserRole } from '../../common/enums';
import { paginate, Paginated, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AppSetting } from './app-setting.entity';
import { CreateFaqDto, SupportInfo, UpdateFaqDto, UpdatePageDto, UpdateSupportDto } from './dto/content.dto';
import { Faq, FaqAudience } from './faq.entity';
import { PAGE_KEYS, PageKey, SitePage } from './site-page.entity';

const SUPPORT_FIELDS = ['whatsapp', 'phone', 'email', 'hours', 'message'] as const;
const settingKey = (field: string): string => `support.${field}`;

/** What a fresh database starts with, so the apps are never empty. The admin edits all of it. */
const DEFAULT_PAGES: Record<PageKey, { title: string; body: string }> = {
  about: {
    title: 'عن مسك',
    body:
      'مسك منصة عراقية تصل الجمال إلى بيتج. نوفر خبيرات مكياج وشعر وعناية موثوقات يوصلن لحد باب البيت بموعد تختارينه.\n\n' +
      'نتأكد من كل خبيرة قبل انضمامها، وتقدرين تتابعين طريقها على الخريطة وتقيّمينها بعد الخدمة.\n\n' +
      'نخدمكم حالياً في بغداد وبابل، وقريباً خدمة التكسي النسائي.',
  },
  terms: {
    title: 'سياسة الاستخدام',
    body:
      'باستخدامج تطبيق مسك توافقين على هذه الشروط.\n\n' +
      '١. تلتزم الزبونة بإعطاء عنوان وموقع صحيحين وبالتواجد في الموعد المحدد.\n\n' +
      '٢. الدفع نقداً للخبيرة عند إتمام الخدمة ما لم يُذكر خلاف ذلك.\n\n' +
      '٣. يحق للزبونة إلغاء الحجز قبل أن تبدأ الخبيرة طريقها.\n\n' +
      '٤. نحتفظ بحق إيقاف أي حساب يخالف هذه الشروط.',
  },
  privacy: {
    title: 'سياسة الخصوصية',
    body:
      'نحمي بياناتج ونجمع فقط ما يلزم لتقديم الخدمة: الاسم، رقم الهاتف، الموقع وعنوان الحجز.\n\n' +
      'موقعج يُشارك مع الخبيرة المسندة لحجزج فقط، وموقع الخبيرة يُشارك معج فقط أثناء الطريق.\n\n' +
      'لا نبيع بياناتج لأي جهة. تقدرين تطلبين حذف حسابج بالتواصل مع الدعم.',
  },
};

const EXPERT_FAQS_SEEDED = 'seed.expert_faqs';

/** Questions for the expert app; seeded once so deleting them in the dashboard sticks. */
const DEFAULT_EXPERT_FAQS: Array<Pick<Faq, 'question' | 'answer' | 'category'>> = [
  {
    category: 'الطلبات',
    question: 'شلون توصلني الطلبات؟',
    answer: 'تصلج الطلبات القريبة من مناطق عملج كإشعار وبصفحة «الطلبات». أول خبيرة توافق تاخذ الطلب.',
  },
  {
    category: 'المحفظة',
    question: 'ليش ما توصلني طلبات؟',
    answer: 'يجب أن يغطي رصيد محفظتج على الأقل ٢٠٪ من سعر الخدمة، وأن يكون حسابج مفعّلاً وحالتج «متاحة». شحني محفظتج بالتواصل مع الإدارة.',
  },
  {
    category: 'المحفظة',
    question: 'شلون أشحن المحفظة؟',
    answer: 'يتم شحن المحفظة من قبل الإدارة. تواصلي مع الدعم وسيظهر الرصيد وحركاته في «محفظتي».',
  },
  {
    category: 'الطلبات',
    question: 'شنو يصير إذا اعتذرت عن طلب؟',
    answer: 'يُلغى الطلب وتصل الزبونة رسالة اعتذار، ويظهر الطلب في سجلج ضمن «المعتذر عنها».',
  },
  {
    category: 'الرحلة',
    question: 'شلون تشوفني الزبونة بالطريق؟',
    answer: 'عند الضغط على «بدأت الطريق» يُشارك موقعج مع الزبونة على الخريطة لين توصلين. فعّلي إذن الموقع وخلي التطبيق شغال.',
  },
];

const DEFAULT_FAQS: Array<Pick<Faq, 'question' | 'answer' | 'category'>> = [
  {
    category: 'الحجز',
    question: 'شلون أحجز موعد؟',
    answer: 'اختاري الخدمة من الرئيسية، حددي الموعد والموقع، وأكدي الحجز. نرسل الطلب للخبيرات القريبات وأول وحدة توافق تنسند لج.',
  },
  {
    category: 'الحجز',
    question: 'شنو يصير إذا اعتذرت الخبيرة؟',
    answer: 'إذا اعتذرت الخبيرة يُلغى الطلب وتوصلج إشعار، وتگدرين تعيدين الحجز بنفس البيانات بضغطة وحدة.',
  },
  {
    category: 'الحجز',
    question: 'أگدر ألغي الحجز؟',
    answer: 'نعم، تگدرين تلغين الحجز من صفحة «حجوزاتي» قبل ما تبدأ الخبيرة طريقها إلج.',
  },
  {
    category: 'الدفع',
    question: 'شنو طرق الدفع المتوفرة؟',
    answer: 'حالياً الدفع كاش للخبيرة بعد إتمام الخدمة.',
  },
  {
    category: 'التتبع',
    question: 'شلون أتابع الخبيرة؟',
    answer: 'من صفحة الحجز اضغطي «تتبع» لتشوفين الخبيرة على الخريطة وطريقها لين توصل، ويوصلج إشعار بكل مرحلة.',
  },
  {
    category: 'الحساب',
    question: 'شلون أغيّر موقعي أو أضيف عنوان ثاني؟',
    answer: 'من «حسابي» ← «عناويني المحفوظة» تگدرين تضيفين وتعدلين عناوينج وتحددين العنوان الأساسي.',
  },
];

@Injectable()
export class ContentService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ContentService.name);

  constructor(
    @InjectRepository(Faq) private readonly faqs: Repository<Faq>,
    @InjectRepository(SitePage) private readonly pages: Repository<SitePage>,
    @InjectRepository(AppSetting) private readonly settings: Repository<AppSetting>,
  ) {}

  /** Fills the empty tables once; never overwrites what the admin has written. */
  async onApplicationBootstrap(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    try {
      for (const key of PAGE_KEYS) {
        if (!(await this.pages.exists({ where: { key } }))) {
          await this.pages.save(this.pages.create({ key, ...DEFAULT_PAGES[key] }));
        }
      }
      if ((await this.faqs.count()) === 0) {
        await this.faqs.save(
          DEFAULT_FAQS.map((f, i) =>
            this.faqs.create({ ...f, audience: FaqAudience.CUSTOMER, sortOrder: (i + 1) * 10, isActive: true }),
          ),
        );
      }
      if (!(await this.settings.exists({ where: { key: EXPERT_FAQS_SEEDED } }))) {
        await this.faqs.save(
          DEFAULT_EXPERT_FAQS.map((f, i) =>
            this.faqs.create({ ...f, audience: FaqAudience.EXPERT, sortOrder: (i + 1) * 10, isActive: true }),
          ),
        );
        await this.settings.save({ key: EXPERT_FAQS_SEEDED, value: '1' });
      }
    } catch (error) {
      this.logger.warn(`could not seed content: ${(error as Error).message}`);
    }
  }

  // ── Public ──────────────────────────────────────────────

  /** Active questions for this role: everyone's plus the ones aimed at her. Admins see all. */
  listFaqs(role: UserRole): Promise<Faq[]> {
    const audiences =
      role === UserRole.EXPERT
        ? [FaqAudience.ALL, FaqAudience.EXPERT]
        : role === UserRole.CUSTOMER
          ? [FaqAudience.ALL, FaqAudience.CUSTOMER]
          : Object.values(FaqAudience);
    return this.faqs.find({
      where: { isActive: true, audience: In(audiences) },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
  }

  async page(key: string): Promise<SitePage> {
    if (!PAGE_KEYS.includes(key as PageKey)) throw new NotFoundException('الصفحة غير موجودة');
    const page = await this.pages.findOne({ where: { key: key as PageKey } });
    if (!page) throw new NotFoundException('الصفحة غير موجودة');
    return page;
  }

  async support(): Promise<SupportInfo> {
    const rows = await this.settings.find();
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const value = (field: (typeof SUPPORT_FIELDS)[number]): string => map.get(settingKey(field)) ?? '';
    return {
      whatsapp: value('whatsapp'),
      phone: value('phone'),
      email: value('email'),
      hours: value('hours'),
      message: value('message'),
    };
  }

  // ── Admin ───────────────────────────────────────────────

  async adminFaqs(query: PaginationQueryDto): Promise<Paginated<Faq>> {
    const [items, total] = await this.faqs.findAndCount({
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
      skip: query.skip,
      take: query.limit,
    });
    return paginate(items, total, query);
  }

  createFaq(dto: CreateFaqDto): Promise<Faq> {
    return this.faqs.save(
      this.faqs.create({
        question: dto.question,
        answer: dto.answer,
        category: dto.category || null,
        audience: dto.audience ?? FaqAudience.ALL,
        sortOrder: dto.sortOrder ?? 0,
        isActive: dto.isActive ?? true,
      }),
    );
  }

  async updateFaq(id: string, dto: UpdateFaqDto): Promise<Faq> {
    const faq = await this.faqs.findOne({ where: { id } });
    if (!faq) throw new NotFoundException('السؤال غير موجود');
    if (dto.question !== undefined) faq.question = dto.question;
    if (dto.answer !== undefined) faq.answer = dto.answer;
    if (dto.category !== undefined) faq.category = dto.category || null;
    if (dto.audience !== undefined) faq.audience = dto.audience;
    if (dto.sortOrder !== undefined) faq.sortOrder = dto.sortOrder;
    if (dto.isActive !== undefined) faq.isActive = dto.isActive;
    return this.faqs.save(faq);
  }

  async deleteFaq(id: string): Promise<void> {
    const result = await this.faqs.delete(id);
    if (!result.affected) throw new NotFoundException('السؤال غير موجود');
  }

  async updatePage(key: string, dto: UpdatePageDto): Promise<SitePage> {
    if (!PAGE_KEYS.includes(key as PageKey)) throw new NotFoundException('الصفحة غير موجودة');
    const page =
      (await this.pages.findOne({ where: { key: key as PageKey } })) ??
      this.pages.create({ key: key as PageKey });
    page.title = dto.title;
    page.body = dto.body;
    return this.pages.save(page);
  }

  async adminPages(): Promise<SitePage[]> {
    const all = await this.pages.find();
    return PAGE_KEYS.map((key) => all.find((p) => p.key === key)).filter((p): p is SitePage => !!p);
  }

  async updateSupport(dto: UpdateSupportDto): Promise<SupportInfo> {
    for (const field of SUPPORT_FIELDS) {
      const value = dto[field];
      if (value !== undefined) await this.settings.save({ key: settingKey(field), value });
    }
    return this.support();
  }
}
