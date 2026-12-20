// Load .env before anything else so DATABASE_URL and SUPER_ADMIN_* are available
import fs from 'fs';
import path from 'path';
(function loadEnv() {
  const envPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const line of lines) {
    const match = line.match(/^([^#=\s][^=]*)=(.*)$/);
    if (match) {
      const key = match[1].trim();
      const value = match[2].trim().replace(/^["']|["']$/g, '');
      if (!process.env[key]) process.env[key] = value;
    }
  }
})();

import { PrismaClient, UserRole, TenantStatus, Prisma } from '../src/generated/prisma';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

const prisma = new PrismaClient();

const superAdminCredentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
});

async function seedSuperAdmin() {
  const parsed = superAdminCredentialsSchema.safeParse({
    email: process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase(),
    password: process.env.SUPER_ADMIN_PASSWORD,
    name: process.env.SUPER_ADMIN_NAME?.trim() || 'Super Admin',
  });

  if (!process.env.SUPER_ADMIN_EMAIL && !process.env.SUPER_ADMIN_PASSWORD) {
    console.log('Super admin credentials are not set; skipping super admin seed.');
    return;
  }

  if (!parsed.success) {
    throw new Error(
      'Set SUPER_ADMIN_EMAIL to a valid email and SUPER_ADMIN_PASSWORD to at least 8 characters.',
    );
  }

  const { email, password, name } = parsed.data;
  const existingUser = await prisma.user.findUnique({ where: { email } });

  if (existingUser && existingUser.role !== UserRole.SUPER_ADMIN) {
    throw new Error(`The account ${email} already exists and is not a super admin.`);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      name,
      status: 'active',
      emailVerifiedAt: existingUser?.emailVerifiedAt ?? new Date(),
    },
    create: {
      email,
      passwordHash,
      name,
      role: UserRole.SUPER_ADMIN,
      status: 'active',
      emailVerifiedAt: new Date(),
    },
  });

  console.log(`Super admin ready: ${user.email}`);
}

async function main() {
  await seedSuperAdmin();

  // Create default plan
  const planData = {
    name: 'Starter',
    price: 0,
    maxWebsites: 3,
    maxPagesPerSite: 20,
    maxStorageMb: 500,
    maxSubUsers: 5,
    features: ['blog', 'forms', 'seo', 'multilanguage'],
  };
  const existingPlan = await prisma.plan.findFirst({ where: { name: planData.name } });
  const plan = existingPlan
    ? existingPlan
    : await prisma.plan.create({ data: planData });

  const client = await prisma.user.upsert({
    where: { email: 'client@demo.com' },
    update: {},
    create: {
      email: 'client@demo.com',
      passwordHash: await bcrypt.hash('Client@123!', 12),
      name: 'Demo Client',
      role: UserRole.CLIENT,
      status: 'active',
      emailVerifiedAt: new Date(),
    },
  });

  const existingTenant = await prisma.tenant.findFirst({ where: { name: 'Demo Company' } });
  const tenant = existingTenant
    ? await prisma.tenant.update({
        where: { id: existingTenant.id },
        data: { planId: plan.id, status: TenantStatus.ACTIVE, ownerUserId: client.id },
      })
    : await prisma.tenant.create({
        data: {
          name: 'Demo Company',
          planId: plan.id,
          status: TenantStatus.ACTIVE,
          ownerUserId: client.id,
        },
      });

  await prisma.user.update({
    where: { id: client.id },
    data: { tenantId: tenant.id },
  });

  // ── Section types (PRD: Header, Hero, About, Services, Gallery, Testimonials, Team, FAQ,
  //    CTA, Contact, Blog listing, Embed, Footer). Content schemas are JSON Schema; the editor
  //    generates forms from them. Strings are translatable unless format is image/url/color.
  const text = (title: string, extra: Record<string, unknown> = {}) => ({ type: 'string', title, ...extra });
  const rich = (title: string) => ({ type: 'string', title, format: 'richtext' });
  const image = (title = 'Image') => ({ type: 'string', title, format: 'image' });
  const button = (title = 'Button') => ({
    type: 'object', title,
    properties: { label: text('Label'), href: text('Link', { format: 'url', 'x-translatable': false }) },
  });
  const list = (title: string, properties: Record<string, unknown>) => ({
    type: 'array', title, items: { type: 'object', properties },
  });

  const sectionTypes = [
    { key: 'header', name: 'Header', variants: ['classic', 'centered', 'transparent'], contentSchema: { type: 'object', properties: {
      showLanguageSwitcher: { type: 'boolean', title: 'Show language switcher' },
      announcementText: text('Announcement bar text (blank = hidden)'), announcementHref: text('Announcement link', { format: 'url', 'x-translatable': false }), announcementLinkLabel: text('Announcement link label'),
      cta: button('Header button') } } },
    { key: 'hero', name: 'Hero', variants: ['centered', 'split', 'minimal', 'image-left', 'image-right', 'background', 'video'], contentSchema: { type: 'object', required: ['heading'], properties: {
      heading: text('Heading', { maxLength: 120 }), subheading: text('Subheading', { maxLength: 300 }), image: image('Background image'),
      videoUrl: text('Video URL (mp4/webm, for the Video variant)', { format: 'url', 'x-translatable': false }),
      parallax: { type: 'boolean', title: 'Parallax background' },
      stats: list('Stats row', { value: text('Value (e.g. 120+ or 99%)', { 'x-translatable': false }), label: text('Label') }),
      badge: text('Badge (small pill above heading)'),
      primaryButton: button('Primary button'), secondaryButton: button('Secondary button') } } },
    { key: 'about', name: 'About', variants: ['default', 'reverse'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), body: rich('Body'), image: image() } } },
    { key: 'services', name: 'Services / Features', variants: ['grid', 'list', 'cards'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), intro: text('Intro'),
      items: list('Services', { title: text('Title'), description: text('Description'), icon: text('Icon name', { 'x-translatable': false }), image: image(), link: button('Link') }) } } },
    { key: 'gallery', name: 'Gallery', variants: ['masonry', 'grid', 'carousel'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), images: list('Images', { image: image(), caption: text('Caption') }) } } },
    { key: 'testimonials', name: 'Testimonials', variants: ['carousel', 'grid'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), items: list('Testimonials', { quote: text('Quote'), name: text('Name', { 'x-translatable': false }), role: text('Role'), rating: { type: 'integer', title: 'Rating (1-5 stars)', minimum: 1, maximum: 5 }, photo: image('Photo') }) } } },
    { key: 'team', name: 'Team', variants: ['grid', 'list'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), members: list('Members', { name: text('Name', { 'x-translatable': false }), role: text('Role'), bio: text('Bio'), photo: image('Photo') }) } } },
    { key: 'faq', name: 'FAQ', variants: ['accordion', 'two-column'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), items: list('Questions', { question: text('Question'), answer: rich('Answer') }) } } },
    { key: 'cta', name: 'Call to action', variants: ['centered', 'banner'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), body: text('Body'), button: button() } } },
    { key: 'contact', name: 'Contact', variants: ['default', 'split', 'form'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), intro: text('Intro'),
      formId: text('Form ID', { 'x-translatable': false }),
      locationIds: { type: 'array', title: 'Locations (empty = all)', items: { type: 'string' } },
      showMap: { type: 'boolean', title: 'Show map' } } } },
    { key: 'blog-listing', name: 'Blog listing', variants: ['grid', 'list'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), categoryId: text('Category ID (optional)', { 'x-translatable': false }),
      postsPerPage: { type: 'integer', title: 'Posts per page', minimum: 1, maximum: 50 }, showPagination: { type: 'boolean', title: 'Pagination' } } } },
    { key: 'embed', name: 'Embed', variants: ['default', 'full-width'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), kind: { type: 'string', title: 'Type', enum: ['video', 'map', 'html'] },
      url: text('Video or map URL', { format: 'url', 'x-translatable': false }), html: text('Custom HTML', { 'x-translatable': false }) } } },
    { key: 'pricing', name: 'Pricing', variants: ['default', 'cards'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), subheading: text('Subheading'),
      plans: list('Plans', { name: text('Plan name'), priceMonthly: text('Monthly price (e.g. $29)', { 'x-translatable': false }), priceYearly: text('Yearly price (blank = no toggle)', { 'x-translatable': false }), period: text('Period note (e.g. /month)'), features: { type: 'array', title: 'Features (one per line)', items: { type: 'string' } }, highlight: { type: 'boolean', title: 'Highlight (Popular)' }, cta: button('Plan button') }) } } },
    { key: 'countdown', name: 'Countdown timer', variants: ['default', 'banner'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), body: text('Body'),
      targetDate: text('Target date & time ISO (e.g. 2027-01-01T00:00:00)', { 'x-translatable': false }), button: button() } } },
    { key: 'newsletter', name: 'Newsletter signup', variants: ['default', 'banner'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), body: text('Body'),
      formId: text('Form ID (blank = first form)', { 'x-translatable': false }), buttonLabel: text('Button label') } } },
    { key: 'logo-cloud', name: 'Logo cloud', variants: ['marquee', 'grid'], contentSchema: { type: 'object', properties: {
      heading: text('Heading'), logos: list('Logos', { name: text('Name', { 'x-translatable': false }), image: image('Logo image') }) } } },
    { key: 'footer', name: 'Footer', variants: ['simple', 'columns'], contentSchema: { type: 'object', properties: {
      text: text('Footer text'), copyright: text('Copyright line (blank = auto)'), showPrimaryLocation: { type: 'boolean', title: 'Show primary location' }, showBackToTop: { type: 'boolean', title: 'Back-to-top button' },
      social: list('Social links', { network: text('Network', { 'x-translatable': false }), url: text('URL', { format: 'url', 'x-translatable': false }) }) } } },
  ];

  for (const st of sectionTypes) {
    await prisma.sectionType.upsert({
      where: { key: st.key },
      update: { name: st.name, contentSchema: st.contentSchema as Prisma.InputJsonValue, variants: st.variants },
      create: { ...st, contentSchema: st.contentSchema as Prisma.InputJsonValue },
    });
  }

  // ── Template: supported sections + demo pages used by the "New website" wizard (F2.2).
  const t = (en: string) => ({ en });
  const supportedSections = {
    sections: sectionTypes.map((st) => ({ key: st.key, variants: st.variants })),
    demoPages: [
      {
        title: t('Home'), slug: t('home'), isHome: true,
        sections: [
          { key: 'header', variant: 'classic', content: { showLanguageSwitcher: true, cta: { label: t('Contact us'), href: '/contact' } } },
          // v5.0 demo: image LEFT, text + buttons right (the layout from the
          // bug reports). Switch the variant or the editor's Image position
          // control to compare image-right / background / centered.
          { key: 'hero', variant: 'image-left', content: { heading: t('We build great things'), subheading: t('A short sentence about your business.'), primaryButton: { label: t('Our services'), href: '/services' }, secondaryButton: { label: t('Contact us'), href: '/contact' } } },
          { key: 'services', variant: 'cards', content: { heading: t('What we do'), items: [
            { title: t('Consulting'), description: t('Expert advice for your project.') },
            { title: t('Design'), description: t('Beautiful, accessible design.') },
            { title: t('Development'), description: t('Fast, reliable websites.') },
          ] } },
          { key: 'testimonials', variant: 'grid', content: { heading: t('What clients say'), items: [{ quote: t('Fantastic team to work with.'), name: 'Alex Doe', role: t('CEO, Example Co') }] } },
          { key: 'cta', variant: 'banner', content: { heading: t('Ready to start?'), button: { label: t('Get in touch'), href: '/contact' } } },
          { key: 'footer', variant: 'columns', content: { text: t('© Your Company'), showPrimaryLocation: true } },
        ],
      },
      {
        title: t('About'), slug: t('about'),
        sections: [
          { key: 'about', variant: 'default', content: { heading: t('About us'), body: t('<p>Tell visitors your story.</p>') } },
          { key: 'team', variant: 'grid', content: { heading: t('Our team'), members: [{ name: 'Sam Lee', role: t('Founder') }] } },
        ],
      },
      {
        title: t('Services'), slug: t('services'),
        sections: [
          { key: 'services', variant: 'list', content: { heading: t('Services'), items: [{ title: t('Service one'), description: t('Describe it.') }] } },
          { key: 'faq', variant: 'accordion', content: { heading: t('FAQ'), items: [{ question: t('How long does it take?'), answer: t('<p>Usually 2–4 weeks.</p>') }] } },
        ],
      },
      {
        title: t('Contact'), slug: t('contact'),
        sections: [{ key: 'contact', variant: 'split', content: { heading: t('Contact us'), intro: t('We reply within one business day.'), showMap: true } }],
      },
      {
        title: t('Page not found'), slug: t('404'), isNotFound: true,
        sections: [{ key: 'cta', variant: 'centered', content: { heading: t('Page not found'), body: t('The page you are looking for does not exist.'), button: { label: t('Back home'), href: '/' } } }],
      },
    ],
  };

  const businessTemplate = await prisma.template.findFirst({ where: { name: 'Business Pro' } });
  if (businessTemplate) {
    await prisma.template.update({
      where: { id: businessTemplate.id },
      data: { supportedSections: supportedSections as unknown as Prisma.InputJsonValue },
    });
  } else {
    await prisma.template.create({
      data: {
      name: 'Business Pro',
      status: 'published',
      defaultTheme: { primaryColor: '#1D4ED8', secondaryColor: '#1E3A8A', accentColor: '#F59E0B', headingFont: 'Inter', bodyFont: 'Inter', buttonStyle: 'rounded', layoutWidth: 'boxed', headerLayout: 'logo-left', headerSticky: true, footerLayout: 'columns' },
      supportedSections: supportedSections as unknown as Prisma.InputJsonValue,
      },
    });
  }

  // Platform page templates (F5.3)
  for (const pt of [
    { name: 'Service page', sections: [
      { key: 'hero', variant: 'minimal', content: { heading: t('Service name') } },
      { key: 'services', variant: 'list', content: { heading: t('What is included'), items: [] } },
      { key: 'faq', variant: 'accordion', content: { heading: t('Questions'), items: [] } },
      { key: 'cta', variant: 'banner', content: { heading: t('Interested?'), button: { label: t('Contact us'), href: '/contact' } } },
    ] },
    { name: 'Landing page', sections: [
      { key: 'hero', variant: 'split', content: { heading: t('Headline') } },
      { key: 'services', variant: 'grid', content: { heading: t('Benefits'), items: [] } },
      { key: 'testimonials', variant: 'carousel', content: { heading: t('Testimonials'), items: [] } },
      { key: 'pricing', variant: 'cards', content: { heading: t('Simple pricing'), plans: [{ name: t('Starter'), priceMonthly: '$19', period: t('/month'), features: [t('Feature one'), t('Feature two')], cta: { label: t('Start'), href: '/contact' } }, { name: t('Pro'), priceMonthly: '$49', priceYearly: '$490', period: t('/month'), features: [t('Everything in Starter'), t('Priority support')], highlight: true, cta: { label: t('Start'), href: '/contact' } }] } },
      { key: 'newsletter', variant: 'default', content: { heading: t('Get product updates'), body: t('One email a month. No spam.'), buttonLabel: t('Subscribe') } },
      { key: 'cta', variant: 'centered', content: { heading: t('Get started'), button: { label: t('Sign up'), href: '/contact' } } },
    ] },
  ]) {
    const existingTemplate = await prisma.pageTemplate.findFirst({ where: { name: pt.name, websiteId: null } });
    if (existingTemplate) {
      await prisma.pageTemplate.update({
        where: { id: existingTemplate.id },
        data: { sections: pt.sections as Prisma.InputJsonValue },
      });
    } else {
      await prisma.pageTemplate.create({
        data: { ...pt, sections: pt.sections as Prisma.InputJsonValue },
      });
    }
  }

  console.log('Seed completed successfully.');
  console.log('Demo Client: client@demo.com / Client@123!');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
