export interface FeaturedBanner {
  eyebrow: string;
  title: string;
  subtitle: string;
  url: string;
  imageUrl: string;
}

export interface AdCodes {
  header: string;
  inArticle: string;
  sidebar: string;
  footer: string;
  autoAdsHead: string;
}

export type AdPlacement =
  | 'header'
  | 'homepage'
  | 'between-posts'
  | 'in-article'
  | 'before-content'
  | 'middle-content'
  | 'between-paragraphs'
  | 'after-content'
  | 'sidebar'
  | 'footer';

export type AdTargetType = 'global' | 'post' | 'page';

export interface BannerAdItem {
  id: string;
  name: string;
  placement: AdPlacement;
  code: string;
  enabled: boolean;
  updatedAt: string;
  targetType?: AdTargetType;
  targetIds?: string[];
  paragraphIndex?: number;
}

export interface NavLinkItem {
  id: string;
  label: string;
  url: string;
  openInNewTab: boolean;
  enabled: boolean;
}

export interface LayoutSectionConfig {
  topBar: boolean;
  header: boolean;
  navigation: boolean;
  homepageBanners: boolean;
  heroSlider: boolean;
  trendingPosts: boolean;
  latestPosts: boolean;
  sidebar: boolean;
  sidebarAuthor: boolean;
  sidebarCategories: boolean;
  sidebarPopular: boolean;
  sidebarInstagram: boolean;
  sidebarNewsletter: boolean;
  adsEnabled: boolean;
  homepageNewsletter: boolean;
  footer: boolean;
}

export type HomepageSectionId =
  | 'homepageBanners'
  | 'heroSlider'
  | 'trendingPosts'
  | 'homepageAd'
  | 'latestPosts'
  | 'homepageNewsletter';

export interface LayoutSettings {
  sections: LayoutSectionConfig;
  homepageOrder: HomepageSectionId[];
  trendingTitle: string;
  latestTitle: string;
  newsletterTitle: string;
  newsletterSubtitle: string;
  sidebarPopularTitle: string;
  sidebarCategoriesTitle: string;
  postsPerPage: number;
  navManaged?: boolean;
}

export interface SiteSettings {
  siteTitle: string;
  tagline: string;
  logoUrl: string;
  logoSize?: number;
  showTitleWithLogo?: boolean;
  faviconUrl: string;
  seoTitle: string;
  seoDescription: string;
  contactEmail: string;
  instagramHandle: string;
  pinterestUrl: string;
  facebookUrl: string;
  followItActionUrl: string;
  authorName: string;
  authorRole: string;
  authorBio: string;
  authorAvatar: string;
  blushBg: string;
  surfaceWhite: string;
  charcoalInk: string;
  sageAccent: string;
  blushBadgeBg: string;
  footerCopyright?: string;
  navLinks?: NavLinkItem[];
  navManaged?: boolean;
  footerLinks?: NavLinkItem[];
  layout?: LayoutSettings;
  banner1: FeaturedBanner;
  banner2: FeaturedBanner;
  adCodes: AdCodes;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  group: 'Beauty Care' | 'Home Living' | string;
  description: string;
  imageUrl?: string;
}

export interface PostComment {
  id: string;
  author: string;
  date: string;
  body: string;
}

export type PostStatus = 'published' | 'draft';
export type TextAlignment = 'left' | 'center' | 'right' | 'justify';

export interface AffiliateProductItem {
  id: string;
  url: string;
  title?: string;
  imageUrl?: string;
  asin?: string;
  marketplace?: string;
}

export interface PostItem {
  id: string;
  slug: string;
  title: string;
  category: string;
  categorySlug: string;
  tags?: string[];
  status?: PostStatus;
  excerpt: string;
  content: string;
  imageUrl: string;
  author: string;
  publishedAt: string;
  updatedAt?: string;
  readTime: string;
  featuredInSlider: boolean;
  trending: boolean;
  seoTitle: string;
  seoDescription: string;
  comments: PostComment[];
  adsEnabled?: boolean;
  textAlignDesktop?: TextAlignment;
  textAlignMobile?: TextAlignment;
  textAlignHeadings?: boolean;
  textAlignOverride?: boolean;
  tocEnabled?: boolean;
  affiliateProducts?: AffiliateProductItem[];
}

export type PostDraftStatus = 'editing' | 'pending_publish';

export type DraftSaveStatus =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'retrying'
  | 'permission_denied'
  | 'session_expired';

export interface PostDraft {
  id: string;
  blogId: string | null;
  ownerUid: string;
  ownerEmail: string;
  draftStatus: PostDraftStatus;
  version: number;
  clientUpdatedAt: number;
  lastSavedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  title: string;
  slug: string;
  postStatus: PostStatus;
  category: string;
  categorySlug: string;
  tags: string[];
  excerpt: string;
  content: string;
  imageUrl: string;
  author: string;
  publishedAt: string;
  readTime: string;
  featuredInSlider: boolean;
  trending: boolean;
  seoTitle: string;
  seoDescription: string;
  adsEnabled: boolean;
  textAlignDesktop?: TextAlignment;
  textAlignMobile?: TextAlignment;
  textAlignHeadings?: boolean;
  textAlignOverride?: boolean;
  tocEnabled?: boolean;
  affiliateProducts?: AffiliateProductItem[];
  basePostUpdatedAt?: string;
}

export interface PageItem {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  content: string;
  seoTitle: string;
  seoDescription: string;
  showInNav: boolean;
  showInFooter: boolean;
  updatedAt: string;
  adsEnabled?: boolean;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: string;
}

export interface AdminAuthRecord {
  passwordHash: string;
  passwordSalt: string;
  updatedAt: string;
}

export interface BlogDatabase {
  settings: SiteSettings;
  categories: CategoryItem[];
  posts: PostItem[];
  pages: PageItem[];
  bannerAds?: BannerAdItem[];
  contactMessages: ContactMessage[];
  newsletterSubscribers: string[];
  adminAuth?: AdminAuthRecord;
}
