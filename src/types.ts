export interface StockMarketData {
  symbol: string;
  exchange: string;
  name: string;
  price: string;
  currency: string;
  currencyDisplay: string;
  changePercent: string;
  isPositive: boolean;
  timestamp: string;
}

export interface CommodityItem {
  id: string;
  name: string;
  description: string;
  secondaryText: string;
  ctaText: string;
  imageUrl: string;
  stats: {
    label: string;
    value: string;
  }[];
}

export interface NewsItem {
  id: string;
  title: string;
  badges: string[];
  date: string;
  readTime: string;
  imageUrl: string;
  linkText: string;
}

export interface ReportItem {
  id: string;
  tag: string;
  title: string;
  description: string;
  downloadUrl: string;
  pageCount: string;
  year: string;
  imageUrl: string;
}

export interface EventItem {
  id: string;
  day: string;
  month: string;
  year: string;
  title: string;
  description: string;
  time: string;
  location: string;
  status: 'Upcoming' | 'Webcast Available' | 'Completed';
}

export interface AttachedDoc {
  id: string;
  name: string;
  size: string;
  type: 'pdf' | 'image' | 'other';
  dataUrl: string; // Base64 or external URL
  uploadDate: string;
  slotNumber?: number; // Serial slot 1..10 chosen by admin
  sectionTag?: string; // e.g. "Work Permit", "Offer Letter", "Job Confirmation", "Biometrics VFS", "Medical Record", "Statutory Notice"
  isPrimary?: boolean; // When true, prioritized right below BHP Official Document when searching that section
}

export interface AdminPost {
  id: string;
  title: string;
  refNumber: string;
  content: string; // Description
  category: string;
  author: string;
  date: string;
  status: 'Published' | 'Draft' | 'Archived';
  imageUrl: string; // Primary featured image
  galleryImages: string[]; // All uploaded pictures
  attachedDocuments: AttachedDoc[]; // PDF & Document upload option
  readTime: string;
  badges: string[];

  // Customer / Candidate Details for Full PDF Generation
  candidateName?: string;
  candidatePhotoUrl?: string;
  passportNumber?: string;
  uniqueNumber?: string;
  nationality?: string;
  dateOfBirth?: string;
  jobTitle?: string;
  employerName?: string;
  workLocation?: string;
  salaryPackage?: string;
  visaSubclass?: string;
  issueDate?: string;
  expiryDate?: string;
  tinOrRef?: string;
  idNumber?: string;
  transitionIdNo?: string;
  verificationIdNo?: string;
  updatedAt?: number;
}

export interface PostCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
}
