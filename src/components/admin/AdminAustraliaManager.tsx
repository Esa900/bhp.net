import React, { useState, useEffect, useRef } from 'react';
import {
  Globe,
  Plus,
  Trash2,
  Edit3,
  Search,
  Check,
  Eye,
  FileText,
  FolderPlus,
  CheckCircle2,
  User,
  Layers,
  Filter,
  Upload,
  X,
  Paperclip,
  AlertTriangle,
  ShieldCheck,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  Tag,
  Hash,
  ArrowLeft,
  Briefcase,
  Archive,
  ArchiveRestore,
  Loader2,
} from 'lucide-react';
import { DocumentMenuItem } from '../../data/menuNavigationItems';
import { DocumentType } from '../../types/portal';
import {
  getStoredMenuItems,
  addStoredMenuItem,
  updateStoredMenuItem,
  deleteStoredMenuItem,
  moveStoredMenuItem,
  resetStoredMenuItems,
  syncMenuItemsFromServer,
  MENU_ITEMS_UPDATED_EVENT,
} from '../../utils/menuItemsStorage';
import { AdminPost, AttachedDoc } from '../../types';
import {
  getStoredAdminPosts,
  syncAdminPostsFromServer,
  upsertStoredAdminPostAsync,
  addAttachedDocToPostAsync,
  deleteStoredAdminPostAsync,
  deleteAllStoredAdminPostsAsync,
} from '../../utils/postsStorage';
import {
  uploadBinaryDocument,
  uploadDataUrlDocument,
  compressImageFileToDataUrl,
  inferDocumentType,
  formatFileSize,
} from '../../utils/fileUpload';
import {
  FullPdfDocumentViewer,
  postToUnifiedDoc,
} from '../FullPdfDocumentViewer';
import { PdfSlotManager, SectionOption } from './PdfSlotManager';
import {
  PDF_SLOT_NUMBERS,
  getNextAvailablePdfSlot,
  normalizeSlotNumber,
  sortAttachedDocsBySlot,
  upsertAttachedDocInSlot,
} from '../../utils/attachedDocSorting';

interface AdminAustraliaManagerProps {
  showToast: (msg: string) => void;
}

type AustraliaTab = 'add-post' | 'all-posts' | 'archived' | 'categories';

export const AdminAustraliaManager: React.FC<AdminAustraliaManagerProps> = ({
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<AustraliaTab>('all-posts');

  // -------------------------------------------------------------
  // Categories (Australia 3-line menu items above Job Circular)
  // -------------------------------------------------------------
  const [categories, setCategories] = useState<DocumentMenuItem[]>(() => getStoredMenuItems());
  const [catSearchQuery, setCatSearchQuery] = useState('');
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<DocumentMenuItem | null>(null);
  const [catFormData, setCatFormData] = useState<{
    mainTitle: string;
    subMenu: string;
    fieldLabel: string;
    fieldKey: string;
    placeholder: string;
    sampleValue: string;
    description: string;
    badge: string;
    category: string;
    documentType: DocumentType;
  }>({
    mainTitle: '',
    subMenu: '',
    fieldLabel: 'Reference / ID Number',
    fieldKey: 'tinOrRef',
    placeholder: 'Enter Reference Number...',
    sampleValue: 'REF-928410',
    description: 'Verify official Australia documentation and credentials.',
    badge: 'Official Verified',
    category: 'Work Permit',
    documentType: 'application-form',
  });

  // -------------------------------------------------------------
  // Posts Data
  // -------------------------------------------------------------
  const [posts, setPosts] = useState<AdminPost[]>(() => getStoredAdminPosts());
  const [postSearchQuery, setPostSearchQuery] = useState('');
  const [selectedCatFilter, setSelectedCatFilter] = useState('ALL');
  const [selectedPostForView, setSelectedPostForView] = useState<AdminPost | null>(null);
  const [archivingPostId, setArchivingPostId] = useState<string | null>(null);

  // Form State for Add / Edit Post
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [postForm, setPostForm] = useState<{
    title: string;
    refNumber: string;
    category: string;
    author: string;
    status: 'Published' | 'Draft' | 'Archived';
    content: string;
    imageUrl: string;
    galleryImages: string[];
    attachedDocuments: AttachedDoc[];
    readTime: string;
    badges: string;
    // Customer & Multi-Reference details (matching Canada system)
    candidateName: string;
    candidatePhotoUrl?: string;
    passportNumber: string;
    uniqueNumber: string;
    nationality: string;
    dateOfBirth: string;
    tinOrRef: string;
    idNumber: string;
    verificationIdNo: string;
    jobTitle: string;
    employerName: string;
    workLocation: string;
    salaryPackage: string;
    visaSubclass: string;
    issueDate: string;
    expiryDate: string;
  }>({
    title: '',
    refNumber: '',
    category: '',
    author: 'BHP WORLD Desk',
    status: 'Published',
    content: 'Reference record logged on BHP WORLD (independent portal — not affiliated with BHP Group Ltd or any government agency).',
    imageUrl: '',
    galleryImages: [],
    attachedDocuments: [],
    readTime: '3 min read',
    badges: 'AUSTRALIA, VERIFIED',
    candidateName: '',
    candidatePhotoUrl: '',
    passportNumber: '',
    uniqueNumber: '',
    nationality: 'Bangladeshi',
    dateOfBirth: '1993-01-01',
    tinOrRef: '',
    idNumber: '',
    verificationIdNo: '',
    jobTitle: 'Senior Mining / Maintenance Specialist',
    employerName: 'Sponsoring Employer (Australia)',
    workLocation: 'Perth, WA, Australia',
    salaryPackage: '$135,000 AUD / Year',
    visaSubclass: 'Subclass 482 - TSS (Medium-Term Stream)',
    issueDate: new Date().toISOString().split('T')[0],
    expiryDate: '2028-12-31',
  });

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const candidatePhotoInputRef = useRef<HTMLInputElement | null>(null);

  const [photoPreviewError, setPhotoPreviewError] = useState<boolean>(false);

  const handleCandidatePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    setIsUploadingFiles(true);
    setFormUploadError(null);
    setPhotoPreviewError(false);

    const targetRef =
      postForm.tinOrRef?.trim() ||
      postForm.refNumber?.trim() ||
      postForm.idNumber?.trim() ||
      editingPostId ||
      'AU_PHOTO';
    let immediatePreview = '';
    try {
      immediatePreview = await compressImageFileToDataUrl(file);
      if (immediatePreview) {
        setPostForm((prev) => ({
          ...prev,
          candidatePhotoUrl: immediatePreview,
        }));
      }

      const uploaded = await uploadBinaryDocument(file, 'image', targetRef);
      if (uploaded?.fileUrl) {
        setPostForm((prev) => ({
          ...prev,
          candidatePhotoUrl: uploaded.fileUrl,
        }));
      }
      showToast(`Candidate photo "${file.name}" uploaded & saved cleanly.`);
    } catch (err: any) {
      if (immediatePreview) {
        showToast(`Photo preview ready (${file.name}). Click Save/Publish to keep it.`);
      } else {
        const msg = err?.message || `Failed to upload "${file.name}".`;
        setFormUploadError(msg);
        showToast(`Upload failed: ${msg}`);
      }
    } finally {
      setIsUploadingFiles(false);
      if (inputEl) inputEl.value = '';
    }
  };

  // Quick PDF Add States for Australia Post
  const [quickPdfPost, setQuickPdfPost] = useState<AdminPost | null>(null);
  const [quickSectionTag, setQuickSectionTag] = useState<string>('Australia Work Permit Documents');
  const [customSectionTag, setCustomSectionTag] = useState<string>('');
  const [quickIsPrimary, setQuickIsPrimary] = useState<boolean>(false);
  const [quickSlotNumber, setQuickSlotNumber] = useState<number>(1);
  const [quickSelectedFiles, setQuickSelectedFiles] = useState<{
    name: string;
    size: string;
    type: 'pdf' | 'image' | 'other';
    dataUrl: string;
    rawFile?: File;
  }[]>([]);
  const [isUploadingQuickPdf, setIsUploadingQuickPdf] = useState(false);
  const [quickUploadError, setQuickUploadError] = useState<string | null>(null);
  const [quickUploadStatus, setQuickUploadStatus] = useState<string | null>(null);
  const [isSavingPost, setIsSavingPost] = useState(false);
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const [formUploadError, setFormUploadError] = useState<string | null>(null);
  const [formSaveError, setFormSaveError] = useState<string | null>(null);
  const quickFileInputRef = useRef<HTMLInputElement>(null);

  const handleOpenQuickAddPdf = (post: AdminPost) => {
    setQuickPdfPost(post);
    setQuickSectionTag(categories[0]?.mainTitle || 'Australia Work Permit Documents');
    setCustomSectionTag('');
    setQuickIsPrimary(false);
    setQuickSlotNumber(getNextAvailablePdfSlot(post.attachedDocuments || []));
    setQuickSelectedFiles([]);
    setQuickUploadError(null);
    setQuickUploadStatus(null);
  };

  const handleQuickFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const files = inputEl.files;
    if (!files || files.length === 0) return;
    const filesList = Array.from(files) as File[];
    setQuickUploadError(null);

    const maxBytes = 20 * 1024 * 1024;
    const validFiles: {
      name: string;
      size: string;
      type: 'pdf' | 'image' | 'other';
      dataUrl: string;
      rawFile?: File;
    }[] = [];
    const rejectedErrors: string[] = [];

    for (const file of filesList) {
      if (file.size === 0) {
        rejectedErrors.push(`"${file.name}" ফাইলটি খালি (0 bytes)।`);
        continue;
      }
      if (file.size > maxBytes) {
        rejectedErrors.push(
          `"${file.name}" (${formatFileSize(file.size)}) ২০ এমবি সীমার বেশি। অনুগ্রহ করে ২০ এমবির কম ফাইল বাছুন।`
        );
        continue;
      }
      validFiles.push({
        name: file.name,
        size: formatFileSize(file.size),
        type: inferDocumentType(file.name, file.type),
        dataUrl: '',
        rawFile: file,
      });
    }

    if (rejectedErrors.length > 0) {
      const errMsg = rejectedErrors.join(' ');
      setQuickUploadError(errMsg);
      showToast(errMsg);
    }
    if (validFiles.length > 0) {
      setQuickSelectedFiles((prev) => [...prev, ...validFiles]);
    }
    setTimeout(() => {
      if (inputEl) inputEl.value = '';
    }, 0);
  };

  const handleSaveQuickAddPdf = async () => {
    if (!quickPdfPost) return;
    if (quickSelectedFiles.length === 0) {
      const msg = 'Please select at least one PDF or document to upload.';
      setQuickUploadError(msg);
      showToast(msg);
      return;
    }

    setIsUploadingQuickPdf(true);
    setQuickUploadError(null);
    setQuickUploadStatus('Preparing PDF upload...');

    const finalSection =
      quickSectionTag === 'Other Custom Section' && customSectionTag.trim()
        ? customSectionTag.trim()
        : quickSectionTag;

    const targetRef = quickPdfPost.refNumber || quickPdfPost.id;

    try {
      let latestServerPosts: AdminPost[] | null = null;
      const total = quickSelectedFiles.length;
      const occupied = new Set<number>(
        (quickPdfPost.attachedDocuments || [])
          .map((d) => normalizeSlotNumber(d.slotNumber))
          .filter((n): n is number => n !== undefined)
      );
      const assignQuickSlot = (fileIdx: number): number => {
        if (fileIdx === 0) return Math.max(1, Math.min(10, quickSlotNumber));
        for (const n of PDF_SLOT_NUMBERS) {
          if (n > quickSlotNumber && !occupied.has(n)) {
            occupied.add(n);
            return n;
          }
        }
        for (const n of PDF_SLOT_NUMBERS) {
          if (!occupied.has(n)) {
            occupied.add(n);
            return n;
          }
        }
        return Math.min(10, quickSlotNumber + fileIdx);
      };

      let currentQuickPostId = quickPdfPost.id;
      let currentQuickPost = quickPdfPost;

      for (let i = 0; i < total; i++) {
        const f = quickSelectedFiles[i];
        setQuickUploadStatus(`Uploading ${i + 1} of ${total}: ${f.name}...`);

        let uploadedUrl = f.dataUrl || '';
        let resolvedType: 'pdf' | 'image' | 'other' = f.type;
        let resolvedName = f.name;
        let resolvedSize = f.size;

        if (f.rawFile) {
          const uploaded = await uploadBinaryDocument(f.rawFile, f.type, targetRef);
          uploadedUrl = uploaded.fileUrl;
          resolvedType = uploaded.type;
          resolvedName = uploaded.fileName || f.name;
          resolvedSize = uploaded.sizeStr || f.size;
        } else if (uploadedUrl && uploadedUrl.startsWith('data:')) {
          uploadedUrl = await uploadDataUrlDocument(f.name, uploadedUrl, f.type, targetRef);
        }

        if (!uploadedUrl) {
          throw new Error(`No valid file content for "${f.name}"`);
        }

        setQuickUploadStatus(`Saving ${i + 1} of ${total} to database...`);

        const assignedSlot = assignQuickSlot(i);
        occupied.add(assignedSlot);
        const newDoc: AttachedDoc = {
          id: `att-au-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          name: resolvedName,
          size: resolvedSize,
          type: resolvedType,
          dataUrl: uploadedUrl,
          sectionTag: finalSection,
          isPrimary: i === 0 ? quickIsPrimary : false,
          slotNumber: assignedSlot,
          uploadDate: new Date().toISOString().split('T')[0],
        };

        latestServerPosts = await addAttachedDocToPostAsync({
          postId: currentQuickPostId,
          refNumber: targetRef,
          candidateName: currentQuickPost.candidateName,
          passportNumber: currentQuickPost.passportNumber,
          fullPost: currentQuickPost,
          doc: newDoc,
        });
        if (latestServerPosts) {
          setPosts(latestServerPosts);
          const matched =
            latestServerPosts.find((p) => p.id === currentQuickPostId) ||
            latestServerPosts.find(
              (p) =>
                (p.refNumber === targetRef || p.tinOrRef === targetRef || p.idNumber === targetRef) &&
                p.candidateName === currentQuickPost.candidateName
            ) ||
            latestServerPosts.find(
              (p) =>
                Boolean(currentQuickPost.passportNumber) &&
                p.passportNumber === currentQuickPost.passportNumber &&
                p.candidateName === currentQuickPost.candidateName
            ) ||
            latestServerPosts.find(
              (p) =>
                p.refNumber === targetRef || p.tinOrRef === targetRef || p.idNumber === targetRef
            );
          if (matched) {
            currentQuickPostId = matched.id;
            currentQuickPost = matched;
            setQuickPdfPost(matched);
          }
        }
      }

      if (latestServerPosts) {
        setPosts(latestServerPosts);
      } else {
        const synced = await syncAdminPostsFromServer();
        setPosts(synced);
      }
      showToast(
        `Added ${quickSelectedFiles.length} PDF(s) to #${targetRef} (${finalSection})! Saved to database.`
      );
      setQuickPdfPost(null);
      setQuickSelectedFiles([]);
      setQuickUploadStatus(null);
    } catch (err: any) {
      console.error('Failed to quick-add Australia PDF:', err);
      const errMsg = err?.message || 'Error uploading PDF to server.';
      setQuickUploadError(errMsg);
      setQuickUploadStatus(null);
      showToast(`Upload failed: ${errMsg}`);
    } finally {
      setIsUploadingQuickPdf(false);
    }
  };

  // Sync Categories & Posts from server on mount and subscribe to updates
  useEffect(() => {
    syncAdminPostsFromServer().then(setPosts).catch(() => {});
    syncMenuItemsFromServer().then(setCategories).catch(() => {});

    const handleCatUpdate = () => {
      setCategories(getStoredMenuItems());
    };
    const handlePostsUpdate = () => {
      setPosts(getStoredAdminPosts());
    };
    const handleStorage = () => {
      setCategories(getStoredMenuItems());
      setPosts(getStoredAdminPosts());
    };
    window.addEventListener(MENU_ITEMS_UPDATED_EVENT, handleCatUpdate);
    window.addEventListener('bhp_posts_updated', handlePostsUpdate);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(MENU_ITEMS_UPDATED_EVENT, handleCatUpdate);
      window.removeEventListener('bhp_posts_updated', handlePostsUpdate);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Update default category in post form when categories change
  useEffect(() => {
    if (categories.length > 0 && !postForm.category) {
      setPostForm((prev) => ({
        ...prev,
        category: categories[0].mainTitle,
      }));
    }
  }, [categories]);

  // Intercept Admin Back press and ESC key so user is NEVER kicked out of Admin
  useEffect(() => {
    const handleAdminBack = (e: Event) => {
      if (selectedPostForView) {
        e.preventDefault();
        setSelectedPostForView(null);
      } else if (isCatModalOpen) {
        e.preventDefault();
        setIsCatModalOpen(false);
      } else if (activeTab === 'add-post') {
        e.preventDefault();
        setActiveTab('all-posts');
        setEditingPostId(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedPostForView) {
          e.stopPropagation();
          setSelectedPostForView(null);
        } else if (isCatModalOpen) {
          e.stopPropagation();
          setIsCatModalOpen(false);
        } else if (activeTab === 'add-post') {
          e.stopPropagation();
          setActiveTab('all-posts');
          setEditingPostId(null);
        }
      }
    };

    window.addEventListener('bhp_admin_back_press', handleAdminBack);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('bhp_admin_back_press', handleAdminBack);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedPostForView, isCatModalOpen, activeTab]);

  // -------------------------------------------------------------
  // POST ACTIONS
  // -------------------------------------------------------------
  const handleOpenAddPost = () => {
    setEditingPostId(null);
    setFormUploadError(null);
    setFormSaveError(null);
    setPhotoPreviewError(false);
    const defaultRef = `REF-AU-${Math.floor(100000 + Math.random() * 900000)}`;
    setPostForm({
      title: '',
      refNumber: defaultRef,
      category: categories[0]?.mainTitle || 'Australia Work Permit Documents',
      author: 'BHP WORLD Desk',
      status: 'Published',
      content: 'Reference record logged on BHP WORLD (independent portal — not affiliated with BHP Group Ltd or any government agency).',
      imageUrl: '',
      galleryImages: [],
      attachedDocuments: [],
      readTime: '3 min read',
      badges: 'AUSTRALIA, VERIFIED',
      candidateName: '',
      candidatePhotoUrl: '',
      passportNumber: '',
      uniqueNumber: '',
      nationality: 'Bangladeshi',
      dateOfBirth: '1993-01-01',
      tinOrRef: defaultRef,
      idNumber: `AU-ED-${Math.floor(10000 + Math.random() * 90000)}`,
      verificationIdNo: `VRF-AU-${Math.floor(10000 + Math.random() * 90000)}`,
      jobTitle: 'Senior Mining / Maintenance Specialist',
      employerName: 'Sponsoring Employer (Australia)',
      workLocation: 'Perth, WA, Australia',
      salaryPackage: '$135,000 AUD / Year',
      visaSubclass: 'Subclass 482 - TSS (Medium-Term Stream)',
      issueDate: new Date().toISOString().split('T')[0],
      expiryDate: '2028-12-31',
    });
    setActiveTab('add-post');
  };

  const handleOpenEditPost = (post: AdminPost) => {
    setEditingPostId(post.id);
    setFormUploadError(null);
    setFormSaveError(null);
    setPhotoPreviewError(false);
    const cleanCandidatePhoto =
      post.candidatePhotoUrl && !post.candidatePhotoUrl.includes('unsplash.com')
        ? post.candidatePhotoUrl
        : post.imageUrl && !post.imageUrl.includes('unsplash.com')
        ? post.imageUrl
        : '';
    setPostForm({
      title: post.title,
      refNumber: post.refNumber,
      category: post.category,
      author: post.author,
      status: post.status,
      content: post.content,
      imageUrl: post.imageUrl || '',
      galleryImages: post.galleryImages || [],
      attachedDocuments: sortAttachedDocsBySlot(post.attachedDocuments || []),
      readTime: post.readTime || '3 min read',
      badges: post.badges?.join(', ') || 'AUSTRALIA, VERIFIED',
      candidateName: post.candidateName || '',
      candidatePhotoUrl: cleanCandidatePhoto,
      passportNumber: post.passportNumber || '',
      uniqueNumber: post.uniqueNumber || '',
      nationality: post.nationality || 'Bangladeshi',
      dateOfBirth: post.dateOfBirth || '1993-01-01',
      tinOrRef: post.tinOrRef || post.refNumber || '',
      idNumber: post.idNumber || '',
      verificationIdNo: post.verificationIdNo || '',
      jobTitle: post.jobTitle || 'Senior Mining / Maintenance Specialist',
      employerName: post.employerName || 'Sponsoring Employer (Australia)',
      workLocation: post.workLocation || 'Perth, WA, Australia',
      salaryPackage: post.salaryPackage || '$135,000 AUD / Year',
      visaSubclass: post.visaSubclass || 'Subclass 482 - TSS (Medium-Term Stream)',
      issueDate: post.issueDate || post.date || new Date().toISOString().split('T')[0],
      expiryDate: post.expiryDate || '2028-12-31',
    });
    setActiveTab('add-post');
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPost) return;

    const candidateName = postForm.candidateName.trim() || 'Authorized Client';
    const passportNumber =
      postForm.passportNumber.trim() || `AU-${Math.floor(100000 + Math.random() * 900000)}`;

    const baseRef =
      postForm.tinOrRef?.trim() ||
      postForm.refNumber?.trim() ||
      postForm.idNumber?.trim() ||
      postForm.verificationIdNo?.trim() ||
      `REF-AU-${Math.floor(100000 + Math.random() * 900000)}`;

    const badgesList = postForm.badges
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean);

    const resolvedCategory =
      postForm.category || categories[0]?.mainTitle || 'Australia Work Permit Documents';
    const resolvedTitle = postForm.title.trim() || `${resolvedCategory} — ${candidateName}`;

    const normalizedAttached = sortAttachedDocsBySlot(
      postForm.attachedDocuments.map((att, idx) => ({
        ...att,
        slotNumber: normalizeSlotNumber(att.slotNumber) ?? (idx < 10 ? idx + 1 : undefined),
        sectionTag: att.sectionTag || resolvedCategory,
      }))
    );

    const existingPost = editingPostId ? posts.find((p) => p.id === editingPostId) : null;
    const postData: AdminPost = {
      ...(existingPost || {}),
      id: editingPostId || `post-au-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      title: resolvedTitle,
      refNumber: baseRef,
      tinOrRef: postForm.tinOrRef?.trim() || baseRef,
      idNumber: postForm.idNumber?.trim() || baseRef,
      verificationIdNo: postForm.verificationIdNo?.trim() || baseRef,
      category: resolvedCategory,
      author: postForm.author.trim() || 'BHP Australia Operations',
      date: existingPost?.date || postForm.issueDate || new Date().toISOString().split('T')[0],
      status: postForm.status,
      content: postForm.content,
      imageUrl:
        postForm.candidatePhotoUrl ||
        postForm.imageUrl ||
        'https://images.unsplash.com/photo-1578328819058-b69f3a3b0f6b?auto=format&fit=crop&w=1200&q=80',
      candidatePhotoUrl:
        postForm.candidatePhotoUrl && !postForm.candidatePhotoUrl.includes('unsplash.com')
          ? postForm.candidatePhotoUrl
          : '',
      galleryImages: postForm.galleryImages,
      attachedDocuments: normalizedAttached,
      readTime: postForm.readTime || '3 min read',
      badges: badgesList.length > 0 ? badgesList : ['AUSTRALIA', 'VERIFIED'],
      candidateName,
      passportNumber,
      uniqueNumber: postForm.uniqueNumber.trim() || undefined,
      nationality: postForm.nationality.trim() || 'Bangladeshi',
      dateOfBirth: postForm.dateOfBirth,
      jobTitle: postForm.jobTitle.trim(),
      employerName: postForm.employerName.trim(),
      workLocation: postForm.workLocation.trim(),
      salaryPackage: postForm.salaryPackage.trim(),
      visaSubclass: postForm.visaSubclass.trim(),
      issueDate: postForm.issueDate,
      expiryDate: postForm.expiryDate,
    };

    setIsSavingPost(true);
    setFormSaveError(null);
    try {
      const syncedPosts = await upsertStoredAdminPostAsync(postData);
      if (editingPostId) {
        showToast(
          `Australia post for "${candidateName}" updated in database with ${normalizedAttached.length} PDF(s).`
        );
      } else {
        showToast(
          `Australia post saved to database with ${normalizedAttached.length} PDF(s)! Ref: "${postData.refNumber}"`
        );
      }

      setPosts(syncedPosts);
      setEditingPostId(null);
      setActiveTab('all-posts');
    } catch (err: any) {
      const msg = err?.message || 'Failed to save post to database.';
      setFormSaveError(msg);
      showToast(`Error: ${msg}`);
    } finally {
      setIsSavingPost(false);
    }
  };

  const handleDeletePost = async (id: string, title: string) => {
    try {
      const synced = await deleteStoredAdminPostAsync(id);
      setPosts(synced);
      showToast(`Australia post for "${title}" deleted.`);
    } catch (err: any) {
      showToast(`Failed to delete post: ${err?.message || 'Unknown error'}`);
    }
  };

  const handleToggleArchivePost = async (post: AdminPost) => {
    const isCurrentlyArchived = post.status === 'Archived';
    const nextStatus: AdminPost['status'] = isCurrentlyArchived ? 'Published' : 'Archived';
    const label = post.candidateName || post.title || post.refNumber;
    setArchivingPostId(post.id);
    try {
      const synced = await upsertStoredAdminPostAsync({
        ...post,
        status: nextStatus,
      });
      setPosts(synced);
      showToast(
        isCurrentlyArchived
          ? `Australia post for "${label}" restored & published!`
          : `Australia post for "${label}" archived (হাইড করা হয়েছে)।`
      );
    } catch (err: any) {
      showToast(
        `Failed to ${isCurrentlyArchived ? 'restore' : 'archive'} post: ${err?.message || 'Unknown error'}`
      );
    } finally {
      setArchivingPostId(null);
    }
  };

  const handleDeleteAllAustraliaPosts = async () => {
    if (
      window.confirm(
        'Are you sure you want to delete all Australia posts? All items will be permanently removed.'
      )
    ) {
      try {
        await deleteAllStoredAdminPostsAsync();
        setPosts([]);
        showToast('All Australia posts removed successfully.');
      } catch (err: any) {
        showToast(`Failed to remove posts: ${err?.message || 'Unknown error'}`);
      }
    }
  };

  // Document attachment handler (Slot 1..10 aware — exact collision-free algorithm matching Canada)
  const handleUploadToSlot = async (startSlotNumber: number, filesList: File[]) => {
    if (!filesList || filesList.length === 0) return;

    const newDocs: AttachedDoc[] = [];
    let lastError = '';
    const defaultSection =
      postForm.category || categories[0]?.mainTitle || 'Australia Work Permit Documents';
    const targetRef =
      postForm.tinOrRef?.trim() ||
      postForm.refNumber?.trim() ||
      postForm.idNumber?.trim() ||
      editingPostId ||
      'AU_DOC';

    const occupied = new Set<number>(
      postForm.attachedDocuments
        .map((d) => normalizeSlotNumber(d.slotNumber))
        .filter((n): n is number => n !== undefined)
    );
    const assignSlot = (fileIdx: number): number => {
      if (fileIdx === 0) return Math.max(1, Math.min(10, startSlotNumber));
      for (const n of PDF_SLOT_NUMBERS) {
        if (n > startSlotNumber && !occupied.has(n)) {
          occupied.add(n);
          return n;
        }
      }
      for (const n of PDF_SLOT_NUMBERS) {
        if (!occupied.has(n)) {
          occupied.add(n);
          return n;
        }
      }
      return Math.min(10, startSlotNumber + fileIdx);
    };

    setIsUploadingFiles(true);
    setFormUploadError(null);
    showToast(
      `Uploading ${filesList.length} PDF file(s) to Slot ${String(startSlotNumber).padStart(2, '0')}...`
    );

    try {
      for (let idx = 0; idx < filesList.length; idx++) {
        const file = filesList[idx];
        const targetSlot = assignSlot(idx);
        occupied.add(targetSlot);
        const docType = inferDocumentType(file.name, file.type);
        try {
          const uploaded = await uploadBinaryDocument(file, docType, targetRef);
          newDocs.push({
            id: `au-pdf-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            name: uploaded.fileName || file.name,
            size: uploaded.sizeStr || formatFileSize(file.size),
            type: uploaded.type,
            dataUrl: uploaded.fileUrl,
            slotNumber: targetSlot,
            sectionTag: defaultSection,
            uploadDate: new Date().toISOString().split('T')[0],
          });
        } catch (uploadErr: any) {
          console.error('Australia edit-form upload error:', uploadErr);
          lastError = uploadErr?.message || `Failed to upload ${file.name}`;
        }
      }

      if (newDocs.length > 0) {
        const editingRecord = editingPostId ? posts.find((p) => p.id === editingPostId) : null;
        if (editingPostId && editingRecord) {
          const persistRef =
            postForm.tinOrRef?.trim() ||
            postForm.refNumber?.trim() ||
            postForm.idNumber?.trim() ||
            editingRecord.refNumber ||
            editingPostId;
          let latestPosts: AdminPost[] | null = null;
          let runningAttached = [...postForm.attachedDocuments];
          let currentPostId = editingPostId;
          let currentRecord = editingRecord;
          const matchCandidateName = (postForm.candidateName || editingRecord.candidateName || '').trim();
          const matchPassport = (postForm.passportNumber || editingRecord.passportNumber || '').trim();
          for (const nd of newDocs) {
            try {
              const snapshotAttached = [...runningAttached];
              latestPosts = await addAttachedDocToPostAsync({
                postId: currentPostId,
                refNumber: persistRef,
                candidateName: matchCandidateName,
                passportNumber: matchPassport,
                fullPost: {
                  ...currentRecord,
                  ...postForm,
                  attachedDocuments: snapshotAttached,
                  refNumber: persistRef,
                  id: currentPostId,
                },
                doc: nd,
              });
              runningAttached = upsertAttachedDocInSlot(runningAttached, nd);
              if (latestPosts && !latestPosts.some((p) => p.id === currentPostId)) {
                const migrated =
                  latestPosts.find(
                    (p) =>
                      (p.refNumber === persistRef || p.tinOrRef === persistRef || p.idNumber === persistRef) &&
                      (p.candidateName || '').trim() === matchCandidateName
                  ) ||
                  latestPosts.find(
                    (p) =>
                      Boolean(matchPassport) &&
                      (p.passportNumber || '').trim() === matchPassport &&
                      (p.candidateName || '').trim() === matchCandidateName
                  ) ||
                  latestPosts.find(
                    (p) =>
                      p.refNumber === persistRef || p.tinOrRef === persistRef || p.idNumber === persistRef
                  );
                if (migrated) {
                  currentPostId = migrated.id;
                  currentRecord = migrated;
                  setEditingPostId(migrated.id);
                }
              }
            } catch (err: any) {
              console.warn('Auto-persist Australia edit upload error:', err);
              lastError = err?.message || lastError;
            }
          }
          if (latestPosts) {
            setPosts(latestPosts);
          }
        }

        setPostForm((prev) => {
          const sectionFallback =
            prev.category || categories[0]?.mainTitle || 'Australia Work Permit Documents';
          let updatedList = [...prev.attachedDocuments];
          for (const nd of newDocs) {
            updatedList = upsertAttachedDocInSlot(updatedList, {
              ...nd,
              sectionTag: nd.sectionTag || sectionFallback,
            });
          }
          showToast(
            editingPostId
              ? `Slot ${String(startSlotNumber).padStart(2, '0')} saved to database! Total: ${updatedList.length} PDFs.`
              : `Slot ${String(startSlotNumber).padStart(2, '0')} ready! Total: ${updatedList.length} PDFs (Click Publish/Save)`
          );
          return {
            ...prev,
            attachedDocuments: sortAttachedDocsBySlot(updatedList),
          };
        });
        if (lastError) {
          setFormUploadError(lastError);
        }
      } else if (lastError) {
        setFormUploadError(lastError);
        showToast(`Upload failed: ${lastError}`);
      }
    } catch (err: any) {
      const msg = err?.message || 'File upload error';
      setFormUploadError(msg);
      showToast(`Upload failed: ${msg}`);
    } finally {
      setIsUploadingFiles(false);
    }
  };

  const handleRemoveDoc = (docId: string) => {
    setPostForm((prev) => ({
      ...prev,
      attachedDocuments: prev.attachedDocuments.filter((d) => d.id !== docId),
    }));
    showToast('Document removed from slot.');
  };

  const australiaSectionOptions: SectionOption[] = (() => {
    const seen = new Set<string>();
    const opts: SectionOption[] = [];
    const pushOpt = (value: string, label: string) => {
      if (!seen.has(value)) {
        seen.add(value);
        opts.push({ value, label });
      }
    };
    categories.forEach((cat) => pushOpt(cat.mainTitle, cat.mainTitle));
    pushOpt('Work Permit Documents (ওয়ার্ক পারমিট)', 'Work Permit');
    pushOpt('Job Acceptance Document (জব অ্যাকসেপ্টেন্স)', 'Job Acceptance');
    pushOpt('Job Confirmation & Offer Letter (অফার লেটার)', 'Offer Letter');
    pushOpt('Biometrics & VFS Global (বায়োমেট্রিক ও ভিএফএস)', 'Biometrics VFS');
    pushOpt('Medical Examination (মেডিকেল রিপোর্ট)', 'Medical Report');
    pushOpt('Insurance Documents (ইনস্যুরেন্স ডকুমেন্টস)', 'Insurance Documents');
    pushOpt('Plane Ticket Documents (প্লেন টিকেট)', 'Plane Ticket');
    pushOpt('Commonwealth ImmiCard & Digital ID (ইমি কার্ড)', 'ImmiCard');
    pushOpt('Visa Grant / Statutory Approval', 'Visa Grant');
    pushOpt('Identity & Passport Dossier (আইডেন্টিটি রেকর্ড)', 'Identity Record');
    pushOpt('Other Official Document (অন্যান্য নথি)', 'Other Document');
    return opts;
  })();

  // Gallery image upload
  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const filesList = Array.from(files) as File[];
    const targetRef = postForm.refNumber?.trim() || editingPostId || 'AU_GALLERY';
    setIsUploadingFiles(true);
    setFormUploadError(null);
    let added = 0;
    try {
      for (const file of filesList) {
        try {
          const uploaded = await uploadBinaryDocument(file, 'image', targetRef);
          setPostForm((prev) => ({
            ...prev,
            galleryImages: [...prev.galleryImages, uploaded.fileUrl],
          }));
          added++;
        } catch (err: any) {
          const msg = err?.message || `Failed to upload ${file.name}`;
          setFormUploadError(msg);
          showToast(`Upload failed: ${msg}`);
        }
      }
      if (added > 0) {
        showToast(`Uploaded ${added} gallery image(s) successfully.`);
      }
    } finally {
      setIsUploadingFiles(false);
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleRemoveGalleryImage = (idx: number) => {
    setPostForm((prev) => ({
      ...prev,
      galleryImages: prev.galleryImages.filter((_, i) => i !== idx),
    }));
  };

  // -------------------------------------------------------------
  // CATEGORY ACTIONS (Australia 3-line Menu)
  // -------------------------------------------------------------
  const handleOpenAddCategory = () => {
    setEditingCategory(null);
    setCatFormData({
      mainTitle: '',
      subMenu: '',
      fieldLabel: 'Reference / ID Number',
      fieldKey: 'tinOrRef',
      placeholder: 'Enter Reference Number...',
      sampleValue: 'REF-928410',
      description: 'Verify official Australia documentation and credentials.',
      badge: 'Official Verified',
      category: 'Work Permit',
      documentType: 'application-form',
    });
    setIsCatModalOpen(true);
  };

  const handleOpenEditCategory = (item: DocumentMenuItem) => {
    setEditingCategory(item);
    setCatFormData({
      mainTitle: item.mainTitle,
      subMenu: item.subMenu,
      fieldLabel: item.fieldLabel,
      fieldKey: item.fieldKey,
      placeholder: item.placeholder,
      sampleValue: item.sampleValue,
      description: item.description,
      badge: item.badge,
      category: item.category,
      documentType: item.documentType,
    });
    setIsCatModalOpen(true);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catFormData.mainTitle.trim() || !catFormData.subMenu.trim()) {
      showToast('Error: Main Title and SubMenu are required.');
      return;
    }

    if (editingCategory) {
      updateStoredMenuItem(editingCategory.id, catFormData);
      showToast(`Category "${catFormData.mainTitle}" updated in Australia menu.`);
    } else {
      addStoredMenuItem(catFormData);
      showToast(`New category "${catFormData.mainTitle}" added to Australia 3-line menu.`);
    }

    setCategories(getStoredMenuItems());
    setIsCatModalOpen(false);
  };

  const handleDeleteCategory = (id: string, title: string) => {
    deleteStoredMenuItem(id);
    setCategories(getStoredMenuItems());
    showToast(`Category "${title}" removed from Australia menu.`);
  };

  const handleResetCategories = () => {
    resetStoredMenuItems();
    setCategories(getStoredMenuItems());
    showToast('Australia menu categories reset to default.');
  };

  // Active vs Archived split
  const activePosts = posts.filter((p) => p.status !== 'Archived');
  const archivedPosts = posts.filter((p) => p.status === 'Archived');
  const currentListPool = activeTab === 'archived' ? archivedPosts : activePosts;

  // Filtered lists
  const filteredPosts = currentListPool.filter((p) => {
    const q = postSearchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      (p.candidateName || '').toLowerCase().includes(q) ||
      (p.passportNumber || '').toLowerCase().includes(q) ||
      (p.uniqueNumber || '').toLowerCase().includes(q) ||
      (p.tinOrRef || '').toLowerCase().includes(q) ||
      (p.idNumber || '').toLowerCase().includes(q) ||
      (p.verificationIdNo || '').toLowerCase().includes(q) ||
      (p.refNumber || '').toLowerCase().includes(q) ||
      (p.jobTitle || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q) ||
      (p.title || '').toLowerCase().includes(q) ||
      (p.content || '').toLowerCase().includes(q);
    const matchesCat = selectedCatFilter === 'ALL' || p.category === selectedCatFilter;
    return matchesSearch && matchesCat;
  });

  const filteredCategories = categories.filter((c) =>
    c.mainTitle.toLowerCase().includes(catSearchQuery.toLowerCase()) ||
    c.subMenu.toLowerCase().includes(catSearchQuery.toLowerCase()) ||
    c.fieldLabel.toLowerCase().includes(catSearchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Module Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#1C1E23] p-6 rounded-2xl border border-[#2B2F38] shadow-lg">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <Globe className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-blue-400 uppercase tracking-wider">
                Australia Operations
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                {posts.length} Posts · {categories.length} Categories
              </span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-white mt-1">
              Australia Post & Menu Manager (অস্ট্রেলিয়া ব্যবস্থাপনা)
            </h3>
            <p className="text-xs sm:text-sm text-gray-400 mt-1 max-w-2xl">
              বাম পাশের ৩ লাইনের মেনু (Job Circular এর উপরের অপশনগুলো) ক্যাটাগরি হিসেবে যুক্ত/রিমুভ করুন এবং অস্ট্রেলিয়া জব ও পারমিট পোস্ট পাবলিশ করুন।
            </p>
          </div>
        </div>

        {/* Main Tabs Buttons */}
        <div className="flex items-center gap-2 bg-[#131417] p-1.5 rounded-xl border border-[#2B2E37] shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab('all-posts')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'all-posts'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                : 'text-gray-400 hover:text-white hover:bg-[#1E2026]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>All Post ({activePosts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('archived')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'archived'
                ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                : 'text-gray-400 hover:text-amber-300 hover:bg-[#1E2026]'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archived ({archivedPosts.length})</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAddPost}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'add-post'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                : 'text-gray-400 hover:text-white hover:bg-[#1E2026]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add New Post</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'categories'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                : 'text-gray-400 hover:text-white hover:bg-[#1E2026]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Category (Add/Remove)</span>
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------- */}
      {/* 1. ALL POSTS / ARCHIVED TAB */}
      {/* ------------------------------------------------------- */}
      {(activeTab === 'all-posts' || activeTab === 'archived') && (
        <div className="space-y-4">
          {activeTab === 'archived' && (
            <div className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 text-xs text-amber-200">
              <Archive className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                আর্কাইভ করা পোস্টগুলো ওয়েবসাইটে ক্লায়েন্টরা দেখতে বা সার্চ করতে পারবে না। প্রয়োজন হলে যেকোনো সময়{' '}
                <strong className="text-emerald-300">Restore &amp; Post</strong> বাটনে ক্লিক করে আবার লাইভ করতে পারবেন।
              </p>
            </div>
          )}
          {/* Controls Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-[#1C1E23] p-4 rounded-xl border border-[#2B2F38]">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search candidate, passport, reference ID, job title..."
                value={postSearchQuery}
                onChange={(e) => setPostSearchQuery(e.target.value)}
                className="w-full bg-[#141517] border border-[#2D313A] rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={selectedCatFilter}
                onChange={(e) => setSelectedCatFilter(e.target.value)}
                className="bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 max-w-[200px] truncate"
              >
                <option value="ALL">All Categories ({currentListPool.length})</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.mainTitle}>
                    {c.mainTitle}
                  </option>
                ))}
              </select>

              {activeTab === 'all-posts' && (
                <button
                  type="button"
                  onClick={handleOpenAddPost}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Post</span>
                </button>
              )}

              {activeTab === 'all-posts' && activePosts.length > 0 && (
                <button
                  type="button"
                  onClick={handleDeleteAllAustraliaPosts}
                  className="px-3 py-2 bg-red-950/40 hover:bg-red-900/60 text-red-300 hover:text-white border border-red-800/50 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                  title="Delete all Australia posts completely"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-400" />
                  <span>Delete All Posts (সব মুছুন)</span>
                </button>
              )}
            </div>
          </div>

          {/* Posts List */}
          {filteredPosts.length === 0 ? (
            <div className="p-12 text-center bg-[#17191E] rounded-xl border border-[#26282E] text-gray-400 space-y-3">
              {activeTab === 'archived' ? (
                <>
                  <Archive className="w-10 h-10 mx-auto text-amber-500/60" />
                  <p className="text-sm font-semibold text-gray-300">No archived Australia posts.</p>
                  <p className="text-xs text-gray-500">
                    কোনো পোস্ট আর্কাইভ করা নেই। All Post থেকে যেকোনো পোস্টের Archive বাটনে ক্লিক করে এখানে রাখতে পারবেন।
                  </p>
                </>
              ) : (
                <>
                  <FileText className="w-10 h-10 mx-auto text-gray-500" />
                  <p className="text-sm font-semibold text-gray-300">No Australia posts found.</p>
                  <button
                    type="button"
                    onClick={handleOpenAddPost}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create First Australia Post</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredPosts.map((post) => {
                const isArchived = post.status === 'Archived';
                const isBusy = archivingPostId === post.id;
                return (
                <div
                  key={post.id}
                  className={`border rounded-xl p-5 space-y-3.5 transition-all shadow-sm flex flex-col justify-between ${
                    isArchived
                      ? 'bg-[#18191E] border-amber-500/30 hover:border-amber-400/60'
                      : 'bg-[#1C1E23] border-[#2B2F38] hover:border-blue-500/50'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono font-bold bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded border border-blue-500/30 flex items-center gap-1">
                        <Hash className="w-3 h-3" />
                        {post.tinOrRef || post.refNumber || post.idNumber || 'DOC-AU'}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                          post.status === 'Published'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : post.status === 'Archived'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                            : 'bg-slate-500/20 text-slate-300 border border-slate-500/30'
                        }`}
                      >
                        {post.status === 'Archived' && <Archive className="w-2.5 h-2.5" />}
                        {post.status === 'Archived' ? 'Archived' : post.status}
                      </span>
                    </div>

                    <div>
                      <h4 className="text-sm font-bold text-white leading-snug">
                        {post.candidateName || post.title}
                      </h4>
                      <p className="text-[11px] text-gray-400">
                        {post.passportNumber ? (
                          <>
                            Passport: <strong className="text-gray-200">{post.passportNumber}</strong>
                            {post.uniqueNumber ? (
                              <>
                                {' '}· Unique: <strong className="text-amber-300 font-mono">{post.uniqueNumber}</strong>
                              </>
                            ) : null}
                            {post.nationality ? ` · ${post.nationality}` : ''}
                          </>
                        ) : (
                          post.title
                        )}
                      </p>
                    </div>

                    <div className="text-[11px] text-gray-400 flex items-center gap-2">
                      <span className="text-blue-400 font-semibold">{post.category}</span>
                    </div>

                    {(post.jobTitle || post.employerName || post.workLocation) ? (
                      <div className="p-2.5 bg-[#141517] rounded-lg border border-[#252830] text-xs space-y-1">
                        {post.jobTitle && (
                          <div className="flex items-center justify-between text-gray-300">
                            <span className="text-gray-400">Position:</span>
                            <strong className="text-white">{post.jobTitle}</strong>
                          </div>
                        )}
                        {post.employerName && (
                          <div className="flex items-center justify-between text-gray-300">
                            <span className="text-gray-400">Employer:</span>
                            <span className="text-white">{post.employerName}</span>
                          </div>
                        )}
                        {post.workLocation && (
                          <div className="flex items-center justify-between text-gray-300">
                            <span className="text-gray-400">Location:</span>
                            <span className="text-gray-300">{post.workLocation}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      post.content && (
                        <p className="text-xs text-gray-300 line-clamp-2 leading-relaxed">
                          {post.content}
                        </p>
                      )
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-[#272A32] gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedPostForView(post)}
                        className="text-xs text-blue-400 hover:text-blue-300 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenQuickAddPdf(post)}
                        className="px-2.5 py-1 bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/40 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                        title="Add New PDF to this client"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add New PDF (নতুন পিডিএফ)</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {post.attachedDocuments && post.attachedDocuments.length > 0 && (
                        <span className="text-[10px] font-mono font-bold bg-[#141518] text-gray-400 border border-[#2B2F38] px-2 py-0.5 rounded flex items-center gap-1">
                          <Paperclip className="w-3 h-3 text-blue-400" />
                          <span>{post.attachedDocuments.length} PDF</span>
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenEditPost(post)}
                        className="p-1.5 text-gray-400 hover:text-white hover:bg-[#2B2E37] rounded-lg transition-colors cursor-pointer"
                        title="Edit Post"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleArchivePost(post)}
                        className={
                          isArchived
                            ? 'px-2 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 hover:text-emerald-200 border border-emerald-500/35 rounded-lg text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1 disabled:opacity-50'
                            : 'p-1.5 text-amber-400 hover:text-amber-300 hover:bg-amber-950/60 rounded-lg transition-colors cursor-pointer disabled:opacity-50'
                        }
                        title={
                          isArchived
                            ? 'Restore & Publish Post (আবার পাবলিশ করুন)'
                            : 'Archive / Hide Post (আর্কাইভ করুন)'
                        }
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isArchived ? (
                          <>
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            <span>Restore &amp; Post</span>
                          </>
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePost(post.id, post.candidateName || post.title)}
                        className="p-1.5 text-red-400 hover:text-red-300 hover:bg-red-950/60 rounded-lg transition-colors cursor-pointer"
                        title="Delete Post"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ------------------------------------------------------- */}
      {/* 2. ADD / EDIT AUSTRALIA POST TAB (Matching Canada System) */}
      {/* ------------------------------------------------------- */}
      {activeTab === 'add-post' && (
        <form onSubmit={handleSavePost} className="bg-[#1C1E23] p-6 rounded-2xl border border-[#2B2F38] space-y-5">
          <div className="flex items-center justify-between border-b border-[#2C303B] pb-3">
            <div>
              <h4 className="font-bold text-base text-white">
                {editingPostId
                  ? 'Edit Australia Post'
                  : 'Add New Australia Post (নতুন অস্ট্রেলিয়া পোস্ট যোগ করুন)'}
              </h4>
              <p className="text-xs text-gray-400 mt-0.5">
                অস্ট্রেলিয়া বাম পাশের ৩ লাইনের মেনু ক্যাটাগরি সিলেক্ট করুন এবং প্রার্থীর তথ্য, ভেরিফিকেশন আইডি ও ডকুমেন্টস প্রদান করুন।
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('all-posts');
                  setEditingPostId(null);
                }}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#252830] hover:bg-[#323640] text-gray-200 hover:text-white rounded-lg text-xs font-bold transition-colors cursor-pointer border border-[#3A3F4C]"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-blue-400" />
                <span>← Back to Post List (ফিরে যান)</span>
              </button>
            </div>
          </div>

          {/* Category selection from Australia 3-line menu + Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Australia Category (বাম পাশের ৩ লাইনের মেনু অপশন) <span className="text-red-400">*</span>
              </label>
              <select
                value={postForm.category}
                onChange={(e) => setPostForm({ ...postForm, category: e.target.value })}
                className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.mainTitle}>
                    {c.mainTitle} ({c.subMenu})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Status (স্ট্যাটাস)</label>
              <select
                value={postForm.status}
                onChange={(e) =>
                  setPostForm({
                    ...postForm,
                    status: e.target.value as 'Published' | 'Draft' | 'Archived',
                  })
                }
                className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="Published">Published (লাইভ ও ভেরিফাইড)</option>
                <option value="Draft">Draft (খসড়া)</option>
                <option value="Archived">Archived (হাইড / আর্কাইভ)</option>
              </select>
            </div>
          </div>

          {/* Candidate & Identity Information */}
          <div className="p-4 bg-[#141517] rounded-xl border border-[#282B33] space-y-4">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <User className="w-4 h-4 text-blue-400" />
              Candidate & Identity Information (প্রার্থীর বিবরণ)
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Candidate Full Name (প্রার্থীর নাম)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Mohammad Tanvir Ahmed"
                  value={postForm.candidateName}
                  onChange={(e) => setPostForm({ ...postForm, candidateName: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Passport Number (পাসপোর্ট নম্বর)
                </label>
                <input
                  type="text"
                  placeholder="e.g. A09482103"
                  value={postForm.passportNumber}
                  onChange={(e) => setPostForm({ ...postForm, passportNumber: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 font-mono uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-amber-300 mb-1">
                  Unique Number (ইউনিক সার্চ নম্বর)
                </label>
                <input
                  type="text"
                  placeholder="e.g. BHP-784512"
                  value={postForm.uniqueNumber}
                  onChange={(e) => setPostForm({ ...postForm, uniqueNumber: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-amber-500/50 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400 font-mono uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Nationality</label>
                <input
                  type="text"
                  placeholder="e.g. Bangladeshi"
                  value={postForm.nationality}
                  onChange={(e) => setPostForm({ ...postForm, nationality: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Candidate Photo / Picture Upload & URL (প্রার্থীর ছবি যা PDF এ দেখাবে) */}
            <div className="p-3 bg-[#1A1C21] rounded-xl border border-[#2D313A] space-y-3">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {/* Photo Preview Thumbnail */}
                  <div className="w-16 h-20 rounded-lg border-2 border-dashed border-[#444] bg-[#121316] flex items-center justify-center overflow-hidden shrink-0 relative">
                    {postForm.candidatePhotoUrl && !photoPreviewError ? (
                      <img
                        src={postForm.candidatePhotoUrl}
                        alt="Candidate Preview"
                        onError={() => setPhotoPreviewError(true)}
                        onLoad={() => setPhotoPreviewError(false)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-6 h-6 text-gray-500" />
                    )}
                  </div>
                  <div>
                    <span className="text-xs font-bold text-white block">
                      Candidate Picture / Photo (প্রার্থীর ছবি)
                    </span>
                    <span className="text-[11px] text-gray-400 block mt-0.5">
                      {photoPreviewError
                        ? 'পুরনো ছবিটি লোড করা যায়নি — অনুগ্রহ করে ছবিটি পুনরায় আপলোড করুন।'
                        : 'এই ছবি বা ফটো সরাসরি অফিসিয়াল PDF সার্টিফিকেটে প্রদর্শিত হবে।'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    ref={candidatePhotoInputRef}
                    accept="image/*"
                    onChange={handleCandidatePhotoUpload}
                    className="hidden"
                    id="au-candidate-photo-upload"
                  />
                  <button
                    type="button"
                    onClick={() => candidatePhotoInputRef.current?.click()}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5 shadow"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Picture (ছবি আপলোড)</span>
                  </button>

                  {postForm.candidatePhotoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoPreviewError(false);
                        setPostForm({ ...postForm, candidatePhotoUrl: '' });
                      }}
                      className="px-2.5 py-1.5 bg-[#252830] hover:bg-[#30333C] text-gray-300 hover:text-red-400 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-gray-400 mb-1">
                  অথবা ছবির লিঙ্ক দিন (Or Paste Image URL):
                </label>
                <input
                  type="text"
                  placeholder="https://... or data:image/..."
                  value={postForm.candidatePhotoUrl || ''}
                  onChange={(e) => {
                    setPhotoPreviewError(false);
                    setPostForm({
                      ...postForm,
                      candidatePhotoUrl: e.target.value,
                    });
                  }}
                  className="w-full bg-[#121316] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Reference Numbers matching search keys */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">TIN / Reference Number</label>
                <input
                  type="text"
                  placeholder="REF-AU-928410"
                  value={postForm.tinOrRef || postForm.refNumber}
                  onChange={(e) =>
                    setPostForm({
                      ...postForm,
                      tinOrRef: e.target.value,
                      refNumber: e.target.value,
                    })
                  }
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Offer ID Number</label>
                <input
                  type="text"
                  placeholder="AU-ED-88412"
                  value={postForm.idNumber}
                  onChange={(e) => setPostForm({ ...postForm, idNumber: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Verification ID / WPD No</label>
                <input
                  type="text"
                  placeholder="Enter Verification ID / WPD No"
                  value={postForm.verificationIdNo}
                  onChange={(e) => setPostForm({ ...postForm, verificationIdNo: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 font-mono"
                />
              </div>
            </div>
          </div>

          {/* Employment Details */}
          <div className="p-4 bg-[#141517] rounded-xl border border-[#282B33] space-y-4">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Briefcase className="w-4 h-4 text-blue-400" />
              Job & Australian Employer Authorization (কাজের তথ্য)
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Job Title</label>
                <input
                  type="text"
                  placeholder="e.g. Senior Mining / Maintenance Specialist"
                  value={postForm.jobTitle}
                  onChange={(e) => setPostForm({ ...postForm, jobTitle: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Employer / Sponsor</label>
                <input
                  type="text"
                  placeholder="e.g. Sponsoring Employer (Australia)"
                  value={postForm.employerName}
                  onChange={(e) => setPostForm({ ...postForm, employerName: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Work Location</label>
                <input
                  type="text"
                  placeholder="e.g. Perth, WA, Australia"
                  value={postForm.workLocation}
                  onChange={(e) => setPostForm({ ...postForm, workLocation: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Salary Package / Remuneration</label>
                <input
                  type="text"
                  placeholder="e.g. $135,000 AUD / Year"
                  value={postForm.salaryPackage}
                  onChange={(e) => setPostForm({ ...postForm, salaryPackage: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Issue Date</label>
                <input
                  type="date"
                  value={postForm.issueDate}
                  onChange={(e) => setPostForm({ ...postForm, issueDate: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Expiry Date</label>
                <input
                  type="date"
                  value={postForm.expiryDate}
                  onChange={(e) => setPostForm({ ...postForm, expiryDate: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Visa Subclass / Stream</label>
                <input
                  type="text"
                  placeholder="e.g. Subclass 482 - TSS (Medium-Term Stream)"
                  value={postForm.visaSubclass}
                  onChange={(e) => setPostForm({ ...postForm, visaSubclass: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Post Title (ঐচ্ছিক - খালি রাখলে অটো তৈরি হবে)
                </label>
                <input
                  type="text"
                  placeholder="Optional custom title (auto-generated if blank)"
                  value={postForm.title}
                  onChange={(e) => setPostForm({ ...postForm, title: e.target.value })}
                  className="w-full bg-[#1A1C21] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Notes & File Attachment (Side-by-side matching Canada) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">Notes / Authority Statement</label>
              <textarea
                rows={3}
                placeholder="Reference record logged on BHP WORLD (independent & unofficial)."
                value={postForm.content}
                onChange={(e) => setPostForm({ ...postForm, content: e.target.value })}
                className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <PdfSlotManager
              attachedDocuments={postForm.attachedDocuments}
              defaultSectionTag={
                postForm.category || categories[0]?.mainTitle || 'Australia Work Permit Documents'
              }
              sectionOptions={australiaSectionOptions}
              themeColor="blue"
              isUploadingFiles={isUploadingFiles}
              uploadError={formUploadError}
              onClearUploadError={() => setFormUploadError(null)}
              onUploadToSlot={handleUploadToSlot}
              onUpdateDocuments={(nextDocs) =>
                setPostForm((prev) => ({ ...prev, attachedDocuments: nextDocs }))
              }
              onRemoveDoc={handleRemoveDoc}
            />
          </div>

          {formSaveError && (
            <div className="p-3 rounded-xl bg-red-950/50 border border-red-500/50 text-xs text-red-200 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="break-words">{formSaveError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFormSaveError(null)}
                  className="text-red-400 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#2C303B]">
            <button
              type="button"
              onClick={() => {
                setActiveTab('all-posts');
                setEditingPostId(null);
              }}
              className="px-4 py-2 bg-[#252830] hover:bg-[#323640] text-gray-200 hover:text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors border border-[#3A3F4C]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-blue-400" />
              <span>← Back to Post List (ফিরে যান)</span>
            </button>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('all-posts');
                  setEditingPostId(null);
                }}
                className="px-4 py-2 bg-[#252830] text-gray-300 hover:text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingPost || isUploadingFiles}
                className="px-6 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white rounded-lg text-xs font-bold cursor-pointer shadow-lg shadow-blue-600/30 transition-all flex items-center gap-2"
              >
                {isSavingPost ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>{editingPostId ? 'Save Changes' : 'Publish Australia Post'}</span>
                )}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ------------------------------------------------------- */}
      {/* 3. CATEGORY (ADD / REMOVE) TAB */}
      {/* ------------------------------------------------------- */}
      {activeTab === 'categories' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-[#1C1E23] p-4 rounded-xl border border-[#2B2F38]">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Tag className="w-4 h-4 text-blue-400" />
                <span>Australia 3-Line Menu Categories (বাম পাশের মেনু অপশনসমূহ)</span>
              </h4>
              <p className="text-[11px] text-gray-400 mt-0.5">
                এখানে ক্যাটাগরি যোগ বা রিমুভ করলে ওয়েবসাইটের বাম পাশের ৩ লাইনের মেনু (Job Circular এর উপরে) স্বয়ংক্রিয়ভাবে আপডেট হয়ে যাবে।
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetCategories}
                className="px-3 py-2 bg-[#262A33] hover:bg-[#323742] text-gray-300 hover:text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border border-[#3A404E]"
                title="Restore default categories"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>

              <button
                type="button"
                onClick={handleOpenAddCategory}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add New Category</span>
              </button>
            </div>
          </div>

          {/* Categories Table */}
          <div className="bg-[#1C1E23] rounded-xl border border-[#2B2F38] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#141517] text-gray-400 uppercase tracking-wider text-[10px] border-b border-[#2B2F38]">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Main Title (প্রধান শিরোনাম)</th>
                    <th className="py-3 px-4">SubMenu Link (সাবমেনু লিঙ্ক)</th>
                    <th className="py-3 px-4">Search Field Label</th>
                    <th className="py-3 px-4">Badge</th>
                    <th className="py-3 px-4 text-right">Actions (নিয়ন্ত্রণ)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#26282E]">
                  {categories.map((cat, idx) => (
                    <tr key={cat.id} className="hover:bg-[#1E2026] transition-colors">
                      <td className="py-3 px-4 font-mono text-gray-400">{idx + 1}</td>
                      <td className="py-3 px-4 font-bold text-white">{cat.mainTitle}</td>
                      <td className="py-3 px-4 text-blue-400">{cat.subMenu}</td>
                      <td className="py-3 px-4 text-gray-300 font-mono text-[11px]">{cat.fieldLabel}</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                          {cat.badge || 'Verified'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => moveStoredMenuItem(cat.id, 'up')}
                            disabled={idx === 0}
                            className="p-1 text-gray-400 hover:text-white disabled:opacity-20 cursor-pointer"
                            title="Move Up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStoredMenuItem(cat.id, 'down')}
                            disabled={idx === categories.length - 1}
                            className="p-1 text-gray-400 hover:text-white disabled:opacity-20 cursor-pointer"
                            title="Move Down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditCategory(cat)}
                            className="p-1.5 text-blue-400 hover:bg-blue-950/40 rounded transition-colors cursor-pointer"
                            title="Edit Category"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(cat.id, cat.mainTitle)}
                            className="p-1.5 text-red-400 hover:bg-red-950/40 rounded transition-colors cursor-pointer"
                            title="Remove Category"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------- */}
      {/* MODAL: ADD / EDIT CATEGORY */}
      {/* ------------------------------------------------------- */}
      {isCatModalOpen && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#1C1E23] border border-[#3A3F4C] text-white w-full max-w-lg rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#2C303B] px-6 py-4 shrink-0">
              <div className="flex items-center gap-2">
                <Tag className="w-5 h-5 text-blue-400" />
                <h4 className="font-bold text-base text-white">
                  {editingCategory ? `Edit Category: ${editingCategory.mainTitle}` : 'Add New Category (নতুন ক্যাটাগরি যোগ করুন)'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsCatModalOpen(false)}
                className="text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="p-6 space-y-3.5 flex-1 min-h-0 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Main Title (প্রধান শিরোনাম) <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Australia Work Permit Documents"
                  value={catFormData.mainTitle}
                  onChange={(e) => setCatFormData({ ...catFormData, mainTitle: e.target.value })}
                  className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  SubMenu Link Label (সাবমেনু লিঙ্ক লেখা) <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Employment Application Document See"
                  value={catFormData.subMenu}
                  onChange={(e) => setCatFormData({ ...catFormData, subMenu: e.target.value })}
                  className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-300 mb-1">Search Field Label</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. TIN / Reference Number"
                    value={catFormData.fieldLabel}
                    onChange={(e) => setCatFormData({ ...catFormData, fieldLabel: e.target.value })}
                    className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-300 mb-1">Badge Text</label>
                  <input
                    type="text"
                    placeholder="e.g. TIN & Reference Verified"
                    value={catFormData.badge}
                    onChange={(e) => setCatFormData({ ...catFormData, badge: e.target.value })}
                    className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Description (বর্ণনা)</label>
                <textarea
                  rows={2}
                  placeholder="Verify official Commonwealth Employment Application..."
                  value={catFormData.description}
                  onChange={(e) => setCatFormData({ ...catFormData, description: e.target.value })}
                  className="w-full bg-[#141517] border border-[#2D313A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#2C303B]">
                <button
                  type="button"
                  onClick={() => setIsCatModalOpen(false)}
                  className="px-4 py-2 bg-[#252830] text-gray-300 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors shadow-sm"
                >
                  {editingCategory ? 'Save Changes' : 'Add Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------- */}
      {/* MODAL: VIEW FULL PDF POST DETAILS */}
      {/* ------------------------------------------------------- */}
      {selectedPostForView && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#17181B] border border-[#3A3F4C] text-white w-full max-w-5xl rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden relative">
            <div className="flex items-center justify-between border-b border-[#2C303B] px-4 sm:px-6 py-4 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0" />
                <h4 className="font-bold text-sm sm:text-base text-white truncate">
                  Australia Full Official Document & PDF Preview ({selectedPostForView.refNumber})
                </h4>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedPostForView(null)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#252830] hover:bg-[#323640] text-gray-200 hover:text-white rounded-lg text-xs font-bold transition-colors cursor-pointer border border-[#3A3F4C]"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-blue-400" />
                  <span>← Back to Post List (ফিরে যান)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPostForView(null)}
                  className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-[#252830] transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
              <FullPdfDocumentViewer
                document={postToUnifiedDoc(selectedPostForView, 'australia')}
                onClose={() => setSelectedPostForView(null)}
              />
            </div>

            <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-t border-[#2C303B] shrink-0">
              <button
                type="button"
                onClick={() => setSelectedPostForView(null)}
                className="flex items-center gap-2 px-4 py-2 bg-[#252830] hover:bg-[#323640] text-gray-200 hover:text-white rounded-xl text-xs font-bold transition-colors cursor-pointer border border-[#3A3F4C]"
              >
                <ArrowLeft className="w-4 h-4 text-blue-400" />
                <span>← Back to Australia Post List (ফিরে যান)</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPostForView(null)}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Close (বন্ধ করুন)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------- */}
      {/* MODAL: QUICK ADD PDF (AUSTRALIA POSTS) */}
      {/* ------------------------------------------------------- */}
      {quickPdfPost && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#17181B] border border-[#3A3F4C] text-white w-full max-w-xl rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden relative">
            <div className="flex items-center justify-between border-b border-[#2C303B] px-5 sm:px-7 py-4 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-blue-500/20 text-blue-400">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-base text-white">
                    Add New PDF (নতুন পিডিএফ যোগ করুন)
                  </h4>
                  <p className="text-xs text-gray-400">
                    Client: <strong className="text-white">{quickPdfPost.candidateName || quickPdfPost.title}</strong> · Ref: <strong className="text-blue-400 font-mono">#{quickPdfPost.refNumber}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickPdfPost(null);
                  setQuickSelectedFiles([]);
                  setQuickUploadError(null);
                  setQuickUploadStatus(null);
                }}
                className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-[#252830] transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-7 space-y-5">

            {/* Target Client Reference ID Lock Info */}
            <div className="p-3 bg-[#111316] rounded-xl border border-[#262A34] flex items-center justify-between gap-3 text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-gray-400 block">Candidate / Client</span>
                <span className="font-bold text-white text-sm">{quickPdfPost.candidateName || quickPdfPost.title}</span>
                {quickPdfPost.passportNumber && (
                  <span className="text-gray-400 block text-[11px]">Passport: {quickPdfPost.passportNumber}</span>
                )}
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-gray-400 block">Locked Reference Number</span>
                <span className="font-mono font-bold text-blue-400 text-sm">
                  #{quickPdfPost.refNumber}
                </span>
                <span className="text-[10px] text-emerald-400 font-semibold block">✓ Auto-tied to this ID</span>
              </div>
            </div>

            {/* Section Selection */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-white flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-blue-400" />
                <span>Select Display Section (কোন সেকশনে পিডিএফটি দেখাবে নির্বাচন করুন):</span>
              </label>
              <select
                value={quickSectionTag}
                onChange={(e) => setQuickSectionTag(e.target.value)}
                className="w-full bg-[#111316] border border-[#2D313A] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-blue-500 cursor-pointer font-medium"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.mainTitle}>
                    {c.mainTitle}
                  </option>
                ))}
                <option value="Work Permit Documents (ওয়ার্ক পারমিট)">Work Permit Documents (ওয়ার্ক পারমিট)</option>
                <option value="Job Acceptance Document (জব অ্যাকসেপ্টেন্স)">Job Acceptance Document (জব অ্যাকসেপ্টেন্স)</option>
                <option value="Employment Application & Offer Letter (অফার লেটার)">Employment Application & Offer Letter (অফার লেটার)</option>
                <option value="Job Confirmation Certificate (জব কনফার্মেশন)">Job Confirmation Certificate (জব কনফার্মেশন)</option>
                <option value="Biometric Received Paper of VFS Global (বায়োমেট্রিক ও ভিএফএস)">Biometric Received Paper of VFS Global (বায়োমেট্রিক ও ভিএফএস)</option>
                <option value="Medical Fitness & Health Clearance (মেডিকেল ক্লিয়ারেন্স)">Medical Fitness & Health Clearance (মেডিকেল ক্লিয়ারেন্স)</option>
                <option value="Corporate Overseas Health Cover - OVHC (হেলথ ইনস্যুরেন্স)">Corporate Overseas Health Cover - OVHC (হেলথ ইনস্যুরেন্স)</option>
                <option value="Commonwealth ImmiCard & Digital ID (ইমি কার্ড)">Commonwealth ImmiCard & Digital ID (ইমি কার্ড)</option>
                <option value="Corporate Mobilisation & Flight E-Ticket (এয়ার টিকেট)">Corporate Mobilisation & Flight E-Ticket (এয়ার টিকেট)</option>
                <option value="LMIA Documents (LMIA ডকুমেন্টস)">LMIA Documents (LMIA ডকুমেন্টস)</option>
                <option value="Use of Representative Documents (রিপ্রেজেন্টেটিভ ফর্ম)">Use of Representative Documents (রিপ্রেজেন্টেটিভ ফর্ম)</option>
                <option value="Family Information Documents (ফ্যামিলি ইনফরমেশন)">Family Information Documents (ফ্যামিলি ইনফরমেশন)</option>
                <option value="Insurance Documents (ইনস্যুরেন্স ডকুমেন্টস)">Insurance Documents (ইনস্যুরেন্স ডকুমেন্টস)</option>
                <option value="Plane Ticket Documents (প্লেন টিকেট)">Plane Ticket Documents (প্লেন টিকেট)</option>
                <option value="Visa Documents (ভিসা ডকুমেন্টস)">Visa Documents (ভিসা ডকুমেন্টস)</option>
                <option value="Other Custom Section">Other Custom Section (অন্যান্য কাস্টম সেকশন)</option>
              </select>

              {quickSectionTag === 'Other Custom Section' && (
                <input
                  type="text"
                  placeholder="Enter custom section label..."
                  value={customSectionTag}
                  onChange={(e) => setCustomSectionTag(e.target.value)}
                  className="w-full mt-2 bg-[#111316] border border-[#2D313A] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              )}
            </div>

            {/* Slot 1 to 10 Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-white flex items-center justify-between gap-2">
                <span>Select Upload Slot (সিরিয়াল স্লট নির্বাচন করুন: Slot 1 to 10):</span>
                <span className="text-[11px] font-mono text-blue-400">
                  Selected: SLOT {String(quickSlotNumber).padStart(2, '0')}
                </span>
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {PDF_SLOT_NUMBERS.map((slotNum) => {
                  const existingInSlot = (quickPdfPost.attachedDocuments || []).find(
                    (d, idx) => (normalizeSlotNumber(d.slotNumber) ?? idx + 1) === slotNum
                  );
                  const isSelected = quickSlotNumber === slotNum;
                  return (
                    <button
                      key={slotNum}
                      type="button"
                      onClick={() => setQuickSlotNumber(slotNum)}
                      className={`py-2 px-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-400 shadow-md'
                          : existingInSlot
                          ? 'bg-[#1D2028] text-amber-300 border-amber-500/40 hover:border-amber-400'
                          : 'bg-[#111316] text-gray-300 border-[#2D313A] hover:border-gray-500'
                      }`}
                      title={
                        existingInSlot
                          ? `Slot ${slotNum}: ${existingInSlot.name} (Replace)`
                          : `Slot ${slotNum}: Empty`
                      }
                    >
                      <span className="block font-mono text-[11px] font-black">
                        Slot {String(slotNum).padStart(2, '0')}
                      </span>
                      <span className="block text-[9px] truncate opacity-85">
                        {existingInSlot ? 'Filled' : 'Empty'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Set as Primary toggle */}
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#111316] border border-[#262A34] cursor-pointer hover:border-[#353A48] transition-colors">
              <input
                type="checkbox"
                checked={quickIsPrimary}
                onChange={(e) => setQuickIsPrimary(e.target.checked)}
                className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
              />
              <div className="text-xs">
                <span className="font-bold text-white block">
                  Set as Primary for This Section (এই সেকশনের প্রাইমারি পিডিএফ হিসেবে সেট করুন)
                </span>
                <span className="text-gray-400 text-[11px]">
                  কাস্টমার এই সেকশনে সার্চ দিলে BHP অফিসিয়াল ডকুমেন্টের ঠিক পরেই এটি প্রথমে শো করবে; বাকিগুলো ১–১০ স্লট সিরিয়াল অনুযায়ী দেখাবে।
                </span>
              </div>
            </label>

            {/* File Upload Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-white flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-blue-400" />
                <span>Select PDF or Document Files (এক বা একাধিক পিডিএফ ফাইল সিলেক্ট করুন):</span>
              </label>

              <input
                type="file"
                ref={quickFileInputRef}
                multiple
                accept=".pdf, application/pdf, image/*"
                onChange={handleQuickFileSelect}
                className="hidden"
                id="quick-au-pdf-file-input"
              />

              <div
                role="button"
                tabIndex={0}
                onClick={() => quickFileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    quickFileInputRef.current?.click();
                  }
                }}
                className="block border-2 border-dashed border-[#343946] hover:border-blue-500/60 bg-[#111316] hover:bg-[#15181E] rounded-xl p-5 text-center cursor-pointer transition-colors space-y-2"
              >
                <div className="w-10 h-10 rounded-full bg-blue-500/10 text-blue-400 flex items-center justify-center mx-auto">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-white">
                    Click to browse PDF files from your computer or phone
                  </p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Supports high-resolution scanned PDFs, multi-page dossiers (up to 10 slots — Slot 1–10)
                  </p>
                </div>
              </div>

              {/* Selected Files Preview List */}
              {quickSelectedFiles.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pt-2">
                  <span className="text-[11px] font-bold text-gray-300 block">
                    Selected Files to Upload ({quickSelectedFiles.length}):
                  </span>
                  {quickSelectedFiles.map((file, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-2 rounded-lg bg-[#121417] border border-[#2B2F38] text-xs"
                    >
                      <div className="flex items-center gap-2 overflow-hidden">
                        <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                        <span className="text-white truncate font-medium">{file.name}</span>
                        <span className="text-[10px] text-gray-400 font-mono">({file.size})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setQuickSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1 text-gray-400 hover:text-red-400 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {quickUploadError && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/50 text-xs text-red-200 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="break-words">{quickUploadError}</span>
                </div>
              </div>
            )}

            {quickUploadStatus && !quickUploadError && (
              <div className="p-3 rounded-xl bg-blue-950/50 border border-blue-500/40 text-xs text-blue-200 flex items-center gap-2 font-semibold">
                <RotateCcw className="w-4 h-4 text-blue-400 animate-spin shrink-0" />
                <span>{quickUploadStatus}</span>
              </div>
            )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 px-5 sm:px-7 py-4 border-t border-[#2C303B] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setQuickPdfPost(null);
                  setQuickSelectedFiles([]);
                  setQuickUploadError(null);
                  setQuickUploadStatus(null);
                }}
                disabled={isUploadingQuickPdf}
                className="px-4 py-2 bg-[#252830] hover:bg-[#323640] text-gray-300 hover:text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveQuickAddPdf}
                disabled={isUploadingQuickPdf || quickSelectedFiles.length === 0}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-blue-600/30 transition-colors cursor-pointer"
              >
                {isUploadingQuickPdf ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                    <span>{quickUploadStatus || 'Uploading & Syncing...'}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Save & Publish to Client (#{quickPdfPost.refNumber})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
