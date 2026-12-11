import React, { useState, useEffect, useRef } from 'react';
import {
  Pin,
  Plus,
  Trash2,
  Edit3,
  Search,
  Check,
  Eye,
  Tag,
  FileText,
  Calendar,
  Image as ImageIcon,
  FolderPlus,
  CheckCircle2,
  Clock,
  User,
  ArrowLeft,
  ExternalLink,
  Layers,
  Filter,
  Upload,
  File,
  Download,
  X,
  Hash,
  Sparkles,
  Paperclip,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  FileCheck,
  Maximize2,
  Lock,
  ShieldCheck,
  Shield,
} from 'lucide-react';
import { useAdminData } from '../../context/AdminDataContext';
import { NewsItem, AdminPost, AttachedDoc, PostCategory } from '../../types';
import { FullPdfDocumentViewer, postToUnifiedDoc } from '../FullPdfDocumentViewer';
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
  triggerBrowserFileAction,
  inferDocumentType,
  formatFileSize,
  isCloudUploadSessionReady,
} from '../../utils/fileUpload';

interface AdminPostsManagerProps {
  subView: 'all' | 'new' | 'categories';
  onSwitchSubView: (view: 'all' | 'new' | 'categories') => void;
  showToast: (msg: string) => void;
  onVerifyAdmin?: () => Promise<void>;
  needsAdminVerification?: boolean;
}

const DEFAULT_CATEGORIES: PostCategory[] = [
  {
    id: 'cat-1',
    name: 'Mining & Resources',
    slug: 'mining-resources',
    description: 'Operational updates, extraction technology, and global commodity extraction.',
  },
  {
    id: 'cat-2',
    name: 'Sustainability & ESG',
    slug: 'sustainability-esg',
    description: 'Decarbonisation targets, environmental biodiversity, and ethical governance.',
  },
  {
    id: 'cat-3',
    name: 'Financial & Results',
    slug: 'financial-results',
    description: 'Quarterly reports, shareholder distribution, and corporate capital expenditure.',
  },
  {
    id: 'cat-4',
    name: 'Technology & Innovation',
    slug: 'technology-innovation',
    description: 'Autonomous haulage, electric smelting, and automation developments.',
  },
  {
    id: 'cat-5',
    name: 'Workforce & Community',
    slug: 'workforce-community',
    description: 'Indigenous partnerships, apprenticeship programs, and employee safety.',
  },
];

export const AdminPostsManager: React.FC<AdminPostsManagerProps> = ({
  subView,
  onSwitchSubView,
  showToast,
  onVerifyAdmin,
  needsAdminVerification = false,
}) => {
  const { news, addNews, updateNews, deleteNews } = useAdminData();

  // In-memory taxonomy categories initialized from default list
  const [categories, setCategories] = useState<PostCategory[]>(DEFAULT_CATEGORIES);

  // Initialize Posts from centralized storage
  const [posts, setPosts] = useState<AdminPost[]>(() => getStoredAdminPosts());

  // Subscribe to server sync & real-time posts changes
  useEffect(() => {
    syncAdminPostsFromServer().then(setPosts).catch(() => {});
    const handleSync = () => {
      setPosts(getStoredAdminPosts());
    };
    window.addEventListener('bhp_posts_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('bhp_posts_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  // Filter and Search States
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Published' | 'Draft'>('all');

  // Preview Post Modal State
  const [previewingPost, setPreviewingPost] = useState<AdminPost | null>(null);

  // Editing Post State
  const [editingPostId, setEditingPostId] = useState<string | null>(null);

  // Form State for "Add New Post"
  const [formData, setFormData] = useState({
    title: '',
    refNumber: '',
    content: '', // Description
    category: 'Mining & Resources',
    author: 'BHP Communications Desk',
    date: new Date().toISOString().split('T')[0],
    status: 'Published' as 'Published' | 'Draft',
    imageUrl: '', // Primary cover image
    galleryImages: [] as string[], // Multiple pictures
    attachedDocuments: [] as AttachedDoc[], // PDF and doc pic upload
    readTime: '4 min read',
    badges: 'NEWS, OFFICIAL',
    candidateName: '',
    candidatePhotoUrl: '',
    passportNumber: '',
    jobTitle: '',
    workLocation: '',
    salaryPackage: '',
    visaSubclass: '',
  });

  // Inputs for manual URL adds
  const [singleImgUrlInput, setSingleImgUrlInput] = useState('');
  const [pdfUrlInput, setPdfUrlInput] = useState('');
  const [pdfNameInput, setPdfNameInput] = useState('');

  // Refs for hidden file inputs
  const imageFilesInputRef = useRef<HTMLInputElement>(null);
  const pdfFilesInputRef = useRef<HTMLInputElement>(null);
  const candidatePhotoInputRef = useRef<HTMLInputElement>(null);

  // Handle Candidate Photo upload directly to Firebase Storage
  const handleCandidatePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    setIsUploadingFiles(true);
    setFormUploadError(null);
    const targetRef = formData.refNumber?.trim() || editingPostId || 'BHP_PHOTO';
    try {
      const uploaded = await uploadBinaryDocument(file, 'image', targetRef);
      setFormData((prev) => ({
        ...prev,
        candidatePhotoUrl: uploaded.fileUrl,
      }));
      showToast(`Candidate photo "${file.name}" uploaded successfully.`);
    } catch (err: any) {
      const msg = err?.message || `Failed to upload "${file.name}".`;
      setFormUploadError(msg);
      showToast(`Upload failed: ${msg}`);
    } finally {
      setIsUploadingFiles(false);
      if (inputEl) inputEl.value = '';
    }
  };

  // New Category Form State
  const [catFormData, setCatFormData] = useState({
    name: '',
    slug: '',
    description: '',
  });

  // Open Post Form (Edit Mode)
  const handleOpenEdit = (post: AdminPost) => {
    setEditingPostId(post.id);
    setFormUploadError(null);
    setFormData({
      title: post.title,
      refNumber: post.refNumber || '',
      content: post.content,
      category: post.category,
      author: post.author,
      date: post.date,
      status: post.status,
      imageUrl: post.imageUrl,
      galleryImages: post.galleryImages || (post.imageUrl ? [post.imageUrl] : []),
      attachedDocuments: post.attachedDocuments || [],
      readTime: post.readTime,
      badges: post.badges.join(', '),
      candidateName: post.candidateName || '',
      candidatePhotoUrl: post.candidatePhotoUrl || '',
      passportNumber: post.passportNumber || '',
      jobTitle: post.jobTitle || '',
      workLocation: post.workLocation || '',
      salaryPackage: post.salaryPackage || '',
      visaSubclass: post.visaSubclass || '',
    });
    onSwitchSubView('new');
  };

  const handleResetForm = () => {
    setEditingPostId(null);
    setFormUploadError(null);
    setFormData({
      title: '',
      refNumber: '',
      content: '',
      category: categories[0]?.name || 'Mining & Resources',
      author: 'BHP Communications Desk',
      date: new Date().toISOString().split('T')[0],
      status: 'Published',
      imageUrl: '',
      galleryImages: [],
      attachedDocuments: [],
      readTime: '4 min read',
      badges: 'NEWS, OFFICIAL',
      candidateName: '',
      candidatePhotoUrl: '',
      passportNumber: '',
      jobTitle: '',
      workLocation: '',
      salaryPackage: '',
      visaSubclass: '',
    });
    setSingleImgUrlInput('');
    setPdfUrlInput('');
    setPdfNameInput('');
  };

  // Quick Add PDF Modal State (For "All Posts" direct addition with section choice)
  const [quickPostDoc, setQuickPostDoc] = useState<AdminPost | null>(null);
  const [quickSectionTag, setQuickSectionTag] = useState<string>('Work Permit Documents (ওয়ার্ক পারমিট)');
  const [customSectionTag, setCustomSectionTag] = useState<string>('');
  const [quickIsPrimary, setQuickIsPrimary] = useState<boolean>(false);
  const [quickSelectedFiles, setQuickSelectedFiles] = useState<{ name: string; size: string; type: 'pdf' | 'image' | 'other'; dataUrl: string; rawFile?: File }[]>([]);
  const [isUploadingQuickPdf, setIsUploadingQuickPdf] = useState<boolean>(false);
  const [quickUploadError, setQuickUploadError] = useState<string | null>(null);
  const [quickUploadStatus, setQuickUploadStatus] = useState<string | null>(null);
  const [isSavingPost, setIsSavingPost] = useState<boolean>(false);
  const [isUploadingFiles, setIsUploadingFiles] = useState<boolean>(false);
  const [formUploadError, setFormUploadError] = useState<string | null>(null);
  const [isVerifyingInline, setIsVerifyingInline] = useState<boolean>(false);
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);

  const shouldOfferVerify = (errMsg?: string | null) =>
    Boolean(
      onVerifyAdmin &&
        (needsAdminVerification ||
          !isCloudUploadSessionReady() ||
          (errMsg && /verify admin|permission|auth|প্রবেশাধিকার|সেশন/i.test(errMsg)))
    );

  const handleInlineVerify = async () => {
    if (!onVerifyAdmin || isVerifyingInline) return;
    setIsVerifyingInline(true);
    try {
      await onVerifyAdmin();
      if (isCloudUploadSessionReady()) {
        setFormUploadError(null);
        setQuickUploadError(null);
      }
    } finally {
      setIsVerifyingInline(false);
    }
  };

  const handleOpenQuickAddPdf = (post: AdminPost) => {
    setQuickPostDoc(post);
    setQuickSectionTag('Work Permit Documents (ওয়ার্ক পারমিট)');
    setCustomSectionTag('');
    setQuickIsPrimary(false);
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

  const handleRemoveQuickSelectedFile = (index: number) => {
    setQuickSelectedFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveQuickAddPdf = async () => {
    if (!quickPostDoc) return;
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

    const targetRef = quickPostDoc.refNumber || quickPostDoc.id;

    try {
      let latestServerPosts: AdminPost[] | null = null;
      const total = quickSelectedFiles.length;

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

        const newDoc: AttachedDoc = {
          id: `att-au-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          name: resolvedName,
          size: resolvedSize,
          type: resolvedType,
          dataUrl: uploadedUrl,
          sectionTag: finalSection,
          isPrimary: i === 0 ? quickIsPrimary : false,
          uploadDate: new Date().toISOString().split('T')[0],
        };

        latestServerPosts = await addAttachedDocToPostAsync({
          postId: quickPostDoc.id,
          refNumber: targetRef,
          candidateName: quickPostDoc.candidateName,
          passportNumber: quickPostDoc.passportNumber,
          fullPost: quickPostDoc,
          doc: newDoc,
        });
        if (latestServerPosts) {
          setPosts(latestServerPosts);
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
      setQuickPostDoc(null);
      setQuickSelectedFiles([]);
      setQuickUploadStatus(null);
    } catch (err: any) {
      console.error('Failed to quick-add PDF:', err);
      const errMsg = err?.message || 'Error uploading PDF to server.';
      setQuickUploadError(errMsg);
      setQuickUploadStatus(null);
      showToast(`Upload failed: ${errMsg}`);
    } finally {
      setIsUploadingQuickPdf(false);
    }
  };

  // Helper: Auto-generate reference number
  const handleAutoGenerateRef = () => {
    const year = new Date().getFullYear();
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    const newRef = `BHP-DOC-${year}-${randomNum}`;
    setFormData((prev) => ({ ...prev, refNumber: newRef }));
    showToast(`Generated reference number: ${newRef}`);
  };

  // Handle Multiple Images File Upload to Firebase Storage
  const handleImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const files = inputEl.files;
    if (!files || files.length === 0) return;

    const filesList = Array.from(files) as File[];
    const newImgs: string[] = [];
    const targetRef = formData.refNumber?.trim() || editingPostId || 'BHP_GALLERY';
    let lastError = '';

    setIsUploadingFiles(true);
    setFormUploadError(null);

    try {
      for (const file of filesList) {
        try {
          const uploaded = await uploadBinaryDocument(file, 'image', targetRef);
          newImgs.push(uploaded.fileUrl);
        } catch (err: any) {
          lastError = err?.message || `Failed to upload ${file.name}`;
        }
      }

      if (newImgs.length > 0) {
        setFormData((prev) => {
          const updatedGallery = [...prev.galleryImages, ...newImgs];
          return {
            ...prev,
            galleryImages: updatedGallery,
            imageUrl: prev.imageUrl || updatedGallery[0] || '',
          };
        });
        showToast(`Uploaded ${newImgs.length} image(s) successfully!`);
      }
      if (lastError) {
        setFormUploadError(lastError);
        showToast(`Upload warning: ${lastError}`);
      }
    } finally {
      setIsUploadingFiles(false);
      if (inputEl) inputEl.value = '';
    }
  };

  // Add Image by URL
  const handleAddImageUrl = () => {
    if (!singleImgUrlInput.trim()) return;
    const url = singleImgUrlInput.trim();
    setFormData((prev) => {
      const updatedGallery = [...prev.galleryImages, url];
      return {
        ...prev,
        galleryImages: updatedGallery,
        imageUrl: prev.imageUrl || url,
      };
    });
    setSingleImgUrlInput('');
    showToast('Image URL added to gallery.');
  };

  // Remove Image from Gallery
  const handleRemoveGalleryImage = (indexToRemove: number) => {
    setFormData((prev) => {
      const updatedGallery = prev.galleryImages.filter((_, idx) => idx !== indexToRemove);
      const updatedPrimary =
        prev.imageUrl === prev.galleryImages[indexToRemove]
          ? updatedGallery[0] || ''
          : prev.imageUrl;
      return {
        ...prev,
        galleryImages: updatedGallery,
        imageUrl: updatedPrimary,
      };
    });
  };

  // Set specific image as Cover / Primary
  const handleSetPrimaryImage = (imgUrl: string) => {
    setFormData((prev) => ({ ...prev, imageUrl: imgUrl }));
    showToast('Primary cover image updated.');
  };

  // Handle PDF & Document Picture Upload
  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const files = inputEl.files;
    if (!files || files.length === 0) return;

    const filesList = Array.from(files) as File[];
    const newDocs: AttachedDoc[] = [];
    let lastError = '';
    const defaultSection = formData.category || 'Employment Application & Verification';
    const targetRef = formData.refNumber?.trim() || editingPostId || 'BHP_DOC';

    setIsUploadingFiles(true);
    setFormUploadError(null);
    showToast(`Uploading ${filesList.length} PDF file(s)...`);

    try {
      for (const file of filesList) {
        const docType = inferDocumentType(file.name, file.type);
        try {
          const uploaded = await uploadBinaryDocument(file, docType, targetRef);
          newDocs.push({
            id: `doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            name: uploaded.fileName || file.name,
            size: uploaded.sizeStr || formatFileSize(file.size),
            type: uploaded.type,
            dataUrl: uploaded.fileUrl,
            sectionTag: defaultSection,
            uploadDate: new Date().toISOString().split('T')[0],
          });
        } catch (uploadErr: any) {
          console.error('Posts edit-form upload error:', uploadErr);
          lastError = uploadErr?.message || `Failed to upload ${file.name}`;
        }
      }

      if (newDocs.length > 0) {
        const editingRecord = editingPostId ? posts.find((p) => p.id === editingPostId) : null;
        if (editingPostId && editingRecord) {
          const persistRef = formData.refNumber?.trim() || editingRecord.refNumber || editingPostId;
          let latestPosts: AdminPost[] | null = null;
          for (const nd of newDocs) {
            try {
              latestPosts = await addAttachedDocToPostAsync({
                postId: editingPostId,
                refNumber: persistRef,
                candidateName: formData.candidateName || editingRecord.candidateName,
                passportNumber: formData.passportNumber || editingRecord.passportNumber,
                fullPost: {
                  ...editingRecord,
                  title: formData.title || editingRecord.title,
                  refNumber: persistRef,
                  category: formData.category || editingRecord.category,
                  content: formData.content || editingRecord.content,
                  candidateName: formData.candidateName || editingRecord.candidateName,
                  passportNumber: formData.passportNumber || editingRecord.passportNumber,
                  id: editingPostId,
                },
                doc: nd,
              });
            } catch (err: any) {
              console.warn('Auto-persist post edit upload error:', err);
              lastError = err?.message || lastError;
            }
          }
          if (latestPosts) {
            setPosts(latestPosts);
          }
        }

        setFormData((prev) => {
          const tagged: AttachedDoc[] = newDocs.map((d) => ({
            ...d,
            sectionTag: prev.category || 'Employment Application & Verification',
          }));
          return {
            ...prev,
            attachedDocuments: [...prev.attachedDocuments, ...tagged],
          };
        });
        if (lastError) {
          setFormUploadError(lastError);
        }
        showToast(
          editingPostId
            ? `Added & saved ${newDocs.length} PDF(s) to database!`
            : `Uploaded ${newDocs.length} PDF / document file(s)! Click Publish Post to save.`
        );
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
      if (inputEl) inputEl.value = '';
    }
  };

  // Add PDF by External Link
  const handleAddPdfUrl = () => {
    if (!pdfUrlInput.trim()) return;
    const url = pdfUrlInput.trim();
    const docName =
      pdfNameInput.trim() || url.split('/').pop()?.split('?')[0] || 'Official_Document.pdf';

    const newDoc: AttachedDoc = {
      id: `doc-${Date.now()}`,
      name: docName,
      size: 'Cloud Link',
      type: docName.toLowerCase().endsWith('.pdf') ? 'pdf' : 'other',
      dataUrl: url,
      uploadDate: new Date().toISOString().split('T')[0],
    };

    setFormData((prev) => ({
      ...prev,
      attachedDocuments: [...prev.attachedDocuments, newDoc],
    }));
    setPdfUrlInput('');
    setPdfNameInput('');
    showToast('Document link attached.');
  };

  // Remove Attached Document
  const handleRemoveDoc = (docId: string) => {
    setFormData((prev) => ({
      ...prev,
      attachedDocuments: prev.attachedDocuments.filter((d) => d.id !== docId),
    }));
  };

  // Save Post
  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPost) return;
    if (!formData.title.trim()) {
      showToast('Error: Please enter a post title.');
      return;
    }

    const badgeArray = formData.badges
      .split(',')
      .map((b) => b.trim().toUpperCase())
      .filter(Boolean);

    // Fallback primary image
    const finalPrimaryImage =
      formData.imageUrl ||
      formData.galleryImages[0] ||
      'https://images.unsplash.com/photo-1578328819058-b69f3a3b0f6b?auto=format&fit=crop&w=1200&q=80';

    const normalizedAttached = formData.attachedDocuments.map((att) => ({
      ...att,
      sectionTag: att.sectionTag || formData.category || 'Employment Application & Verification',
    }));

    const postToSave: AdminPost = {
      id: editingPostId || `post-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      title: formData.title.trim(),
      refNumber: formData.refNumber.trim() || `BHP-DOC-${Date.now().toString().slice(-4)}`,
      content: formData.content.trim(),
      category: formData.category,
      author: formData.author.trim() || 'BHP Team',
      date: formData.date,
      status: formData.status,
      imageUrl: finalPrimaryImage,
      galleryImages:
        formData.galleryImages.length > 0 ? formData.galleryImages : [finalPrimaryImage],
      attachedDocuments: normalizedAttached,
      readTime: formData.readTime,
      badges: badgeArray.length > 0 ? badgeArray : ['NEWS'],
      candidateName: formData.candidateName.trim() || undefined,
      candidatePhotoUrl: formData.candidatePhotoUrl?.trim() || undefined,
      passportNumber: formData.passportNumber.trim() || undefined,
      jobTitle: formData.jobTitle.trim() || undefined,
      workLocation: formData.workLocation.trim() || undefined,
      salaryPackage: formData.salaryPackage.trim() || undefined,
      visaSubclass: formData.visaSubclass.trim() || undefined,
    };

    setIsSavingPost(true);
    try {
      const syncedPosts = await upsertStoredAdminPostAsync(postToSave);
      setPosts(syncedPosts);

      if (editingPostId) {
        showToast(`Post "${postToSave.title}" updated and saved to database successfully.`);

        if (postToSave.status === 'Published') {
          const newsItem: NewsItem = {
            id: postToSave.id,
            title: postToSave.title,
            badges: postToSave.badges,
            date: postToSave.date,
            readTime: postToSave.readTime,
            imageUrl: postToSave.imageUrl,
            linkText: 'Read article',
          };
          const existsInNews = news.some((n) => n.id === postToSave.id);
          if (existsInNews) {
            updateNews(postToSave.id, newsItem);
          } else {
            addNews(newsItem);
          }
        } else {
          deleteNews(postToSave.id);
        }
      } else {
        showToast(`Post saved to database! Searchable Ref: "${postToSave.refNumber}"`);

        if (postToSave.status === 'Published') {
          addNews({
            id: postToSave.id,
            title: postToSave.title,
            badges: postToSave.badges,
            date: postToSave.date,
            readTime: postToSave.readTime,
            imageUrl: postToSave.imageUrl,
            linkText: 'Read article',
          });
        }
      }

      handleResetForm();
      onSwitchSubView('all');
    } catch (err: any) {
      const msg = err?.message || 'Failed to save post to database.';
      showToast(`Error: ${msg}`);
    } finally {
      setIsSavingPost(false);
    }
  };

  // Delete Post
  const handleDeletePost = async (id: string, title: string) => {
    try {
      const synced = await deleteStoredAdminPostAsync(id);
      setPosts(synced);
      deleteNews(id);
      showToast(`Post "${title}" deleted.`);
    } catch (err: any) {
      showToast(`Failed to delete post: ${err?.message || 'Unknown error'}`);
    }
  };

  // Delete All Posts
  const handleDeleteAllPosts = async () => {
    if (window.confirm('Are you sure you want to delete all posts? All items will be permanently removed.')) {
      try {
        await deleteAllStoredAdminPostsAsync();
        setPosts([]);
        posts.forEach((p) => deleteNews(p.id));
        showToast('All posts removed successfully.');
      } catch (err: any) {
        showToast(`Failed to delete posts: ${err?.message || 'Unknown error'}`);
      }
    }
  };

  // Add Category
  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catFormData.name.trim()) return;

    const newSlug =
      catFormData.slug.trim() ||
      catFormData.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

    const newCat: PostCategory = {
      id: `cat-${Date.now()}`,
      name: catFormData.name.trim(),
      slug: newSlug,
      description: catFormData.description.trim() || 'Custom created topic category.',
    };

    setCategories((prev) => [...prev, newCat]);
    showToast(`Category "${newCat.name}" added successfully.`);
    setCatFormData({ name: '', slug: '', description: '' });
  };

  const handleDeleteCategory = (id: string, name: string) => {
    setCategories((prev) => prev.filter((c) => c.id !== id));
    showToast(`Category "${name}" deleted.`);
  };

  // Filter posts
  const filteredPosts = posts.filter((p) => {
    const matchesSearch =
      p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.refNumber && p.refNumber.toLowerCase().includes(searchQuery.toLowerCase())) ||
      p.author.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.category.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesCategory =
      selectedCategoryFilter === 'all' || p.category === selectedCategoryFilter;

    const matchesStatus = statusFilter === 'all' || p.status === statusFilter;

    return matchesSearch && matchesCategory && matchesStatus;
  });

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Top Banner Navigation between the 3 Views */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#2C2F36]">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[#0284c7]/20 text-[#38bdf8] border border-[#0284c7]/40">
              <Pin className="w-4 h-4" />
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              {subView === 'new'
                ? editingPostId
                  ? 'Edit Post'
                  : 'Add New Post (নতুন পোস্ট যোগ করুন)'
                : subView === 'categories'
                ? 'Categories'
                : 'All Posts'}
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            {subView === 'new'
              ? 'টাইটেল, রেফারেন্স নম্বর, একাধিক ছবি গ্যালারি, বিস্তারিত বিবরণ ও পিডিএফ ডকুমেন্ট আপলোড করুন।'
              : subView === 'categories'
              ? 'Organize your articles and corporate releases with taxonomy categories.'
              : 'Manage published posts, drafts, authors, reference numbers, and attachments.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              handleResetForm();
              onSwitchSubView('new');
            }}
            className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'new' && !editingPostId
                ? 'bg-[#0284c7] text-white shadow-md'
                : 'bg-[#1E2228] hover:bg-[#2A2E36] text-gray-200 hover:text-white border border-[#343942]'
            }`}
          >
            <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span>Add New Post</span>
          </button>

          <button
            type="button"
            onClick={() => onSwitchSubView('all')}
            className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'all'
                ? 'bg-[#0284c7] text-white shadow-md'
                : 'bg-[#1E2228] hover:bg-[#2A2E36] text-gray-200 hover:text-white border border-[#343942]'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-gray-300" />
            <span>All Posts ({posts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onSwitchSubView('categories')}
            className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'categories'
                ? 'bg-[#0284c7] text-white shadow-md'
                : 'bg-[#1E2228] hover:bg-[#2A2E36] text-gray-200 hover:text-white border border-[#343942]'
            }`}
          >
            <Tag className="w-3.5 h-3.5 text-amber-400" />
            <span>Categories ({categories.length})</span>
          </button>
        </div>
      </div>

      {/* =========================================================================
          VIEW 1: ADD NEW POST / EDIT POST (WITH ALL 5 REQUESTED OPTIONS)
         ========================================================================= */}
      {subView === 'new' && (
        <form onSubmit={handleSavePost} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Column: 
              1. Title (add tytel)
              2. Reference Number (refarence number)
              3. Description (ad description)
              4. Add Picture - Unlimited multiple images (add pitcure)
              5. PDF & Document Pic Upload (pdf pic upload er option)
          */}
          <div className="lg:col-span-2 space-y-5">
            {/* OPTION 1: ADD TITLE (add tytel) */}
            <div className="bg-[#181A1E] p-4 sm:p-5 rounded-xl border border-[#2B2E35] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-200 uppercase tracking-wide flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#38bdf8]"></span>
                  <span>Post Title (টাইটেল যোগ করুন)</span>
                  <span className="text-red-400">*</span>
                </label>
                <span className="text-[11px] text-gray-400 font-mono">
                  {formData.title.length} characters
                </span>
              </div>
              <input
                type="text"
                required
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="Enter title here (যেমন: BHP Expands Operations in Western Australia)..."
                className="w-full bg-[#101114] border border-[#31353E] focus:border-[#0284c7] rounded-lg px-4 py-3 text-base text-white font-semibold focus:outline-none focus:ring-1 focus:ring-[#0284c7] transition-all placeholder:text-gray-500"
              />
            </div>

            {/* OPTION 2: REFERENCE NUMBER (refarence number) */}
            <div className="bg-[#181A1E] p-4 sm:p-5 rounded-xl border border-[#2B2E35] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-200 uppercase tracking-wide flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-amber-400" />
                  <span>Reference Number (রেফারেন্স নম্বর)</span>
                </label>
                <button
                  type="button"
                  onClick={handleAutoGenerateRef}
                  className="text-[11px] text-[#38bdf8] hover:text-[#7dd3fc] font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>Auto Generate Ref</span>
                </button>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400 font-mono text-xs">
                  REF:
                </div>
                <input
                  type="text"
                  value={formData.refNumber}
                  onChange={(e) => setFormData({ ...formData, refNumber: e.target.value })}
                  placeholder="e.g. BHP-REF-2026-0089 or Notice/Circular Number"
                  className="w-full bg-[#101114] border border-[#31353E] focus:border-[#0284c7] rounded-lg pl-14 pr-4 py-2.5 text-sm text-white font-mono focus:outline-none focus:ring-1 focus:ring-[#0284c7] transition-all placeholder:text-gray-500"
                />
              </div>
              <p className="text-[11px] text-gray-400">
                Official document or press circular tracking number for audits and search.
              </p>
            </div>

            {/* OPTIONAL: CLIENT / CANDIDATE PARTICULARS */}
            <div className="bg-[#181A1E] p-4 sm:p-5 rounded-xl border border-[#2B2E35] space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-200 uppercase tracking-wide flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Client / Candidate Particulars (ঐচ্ছিক: ক্লায়েন্টের তথ্য)</span>
                </label>
                <span className="text-[10px] text-gray-400 bg-[#252830] px-2 py-0.5 rounded font-mono">Optional</span>
              </div>
              <p className="text-[11px] text-gray-400">
                যদি এই পোস্টটি নির্দিষ্ট কোনো ক্লায়েন্ট বা প্রার্থীর ডকুমেন্টের হয়, তবে নিচে তার নাম ও পাসপোর্ট নম্বর দিন (অন্যথায় খালি রাখুন)।
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-gray-300 block mb-1">Candidate / Client Name (প্রার্থীর নাম)</label>
                  <input
                    type="text"
                    value={formData.candidateName}
                    onChange={(e) => setFormData({ ...formData, candidateName: e.target.value })}
                    placeholder="e.g. Mohammad Tanvir Ahmed"
                    className="w-full bg-[#101114] border border-[#31353E] focus:border-[#0284c7] rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-300 block mb-1">Passport Number (পাসপোর্ট নম্বর)</label>
                  <input
                    type="text"
                    value={formData.passportNumber}
                    onChange={(e) => setFormData({ ...formData, passportNumber: e.target.value })}
                    placeholder="e.g. A09482103"
                    className="w-full bg-[#101114] border border-[#31353E] focus:border-[#0284c7] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-300 block mb-1">Designation / Role (পদবী)</label>
                  <input
                    type="text"
                    value={formData.jobTitle}
                    onChange={(e) => setFormData({ ...formData, jobTitle: e.target.value })}
                    placeholder="e.g. Senior Mining Specialist"
                    className="w-full bg-[#101114] border border-[#31353E] focus:border-[#0284c7] rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-300 block mb-1">Work Location (কাজের স্থান)</label>
                  <input
                    type="text"
                    value={formData.workLocation}
                    onChange={(e) => setFormData({ ...formData, workLocation: e.target.value })}
                    placeholder="e.g. Perth, Western Australia"
                    className="w-full bg-[#101114] border border-[#31353E] focus:border-[#0284c7] rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Candidate Picture / Photo Upload (প্রার্থীর ছবি - যা PDF ও সার্টিফিকেটে দেখাবে) */}
              <div className="p-3 bg-[#131518] rounded-xl border border-[#2B2E35] space-y-2.5">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-20 rounded-lg border-2 border-dashed border-[#444] bg-[#0E1013] flex items-center justify-center overflow-hidden shrink-0 relative">
                      {formData.candidatePhotoUrl ? (
                        <img
                          src={formData.candidatePhotoUrl}
                          alt="Candidate Preview"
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
                        এই ছবি বা পাসপোর্ট ফটো সরাসরি সার্চ রেজাল্ট এবং অফিসিয়াল PDF সার্টিফিকেটে প্রদর্শিত হবে।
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
                      id="posts-candidate-photo-upload"
                    />
                    <button
                      type="button"
                      onClick={() => candidatePhotoInputRef.current?.click()}
                      className="px-3 py-1.5 bg-[#0284c7] hover:bg-[#0369a1] text-white rounded-lg text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5 shadow"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Picture (ছবি আপলোড)</span>
                    </button>

                    {formData.candidatePhotoUrl && (
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, candidatePhotoUrl: '' }))}
                        className="px-2.5 py-1.5 bg-[#252830] hover:bg-[#30333C] text-gray-300 hover:text-red-400 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <input
                    type="url"
                    value={formData.candidatePhotoUrl}
                    onChange={(e) => setFormData((prev) => ({ ...prev, candidatePhotoUrl: e.target.value }))}
                    placeholder="Or paste candidate photo direct image URL (https://...)"
                    className="w-full bg-[#101114] border border-[#2B2E35] focus:border-[#0284c7] rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none font-mono"
                  />
                </div>
              </div>
            </div>

            {/* OPTION 3: ADD PICTURES (Multiple Pictures Support - unlimited) */}
            <div className="bg-[#181A1E] p-4 sm:p-5 rounded-xl border border-[#2B2E35] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-gray-200 uppercase tracking-wide flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-[#38bdf8]" />
                  <span>
                    Add Pictures (ছবি আপলোড করুন - একাধিক ছবির সাপোর্ট)
                  </span>
                </label>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#0284c7]/20 text-[#38bdf8] border border-[#0284c7]/30">
                  {formData.galleryImages.length} Image(s) Attached
                </span>
              </div>

              {/* Upload Dropzone & Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* File picker button */}
                <div>
                  <input
                    type="file"
                    ref={imageFilesInputRef}
                    multiple
                    accept="image/*"
                    onChange={handleImagesUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => imageFilesInputRef.current?.click()}
                    className="w-full py-4 px-4 rounded-xl border-2 border-dashed border-[#38404D] hover:border-[#0284c7] bg-[#121417] hover:bg-[#16191E] flex flex-col items-center justify-center gap-2 text-center transition-all cursor-pointer group"
                  >
                    <div className="p-2 rounded-full bg-[#1E2228] group-hover:bg-[#0284c7]/20 text-[#38bdf8] transition-colors">
                      <Upload className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white group-hover:text-[#38bdf8]">
                        Click to Upload Photos
                      </div>
                      <div className="text-[11px] text-gray-400">
                        Supports multiple files at once (JPG, PNG, WebP)
                      </div>
                    </div>
                  </button>
                </div>

                {/* Add by Image URL */}
                <div className="p-3.5 bg-[#121417] rounded-xl border border-[#2B2E35] flex flex-col justify-between gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                      Or Add Image by URL
                    </label>
                    <input
                      type="url"
                      value={singleImgUrlInput}
                      onChange={(e) => setSingleImgUrlInput(e.target.value)}
                      placeholder="https://images.unsplash.com/..."
                      className="w-full bg-[#181A1E] border border-[#31353E] rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#0284c7]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="w-full py-1.5 bg-[#1F242C] hover:bg-[#282F3A] text-gray-200 hover:text-white text-xs font-semibold rounded-lg border border-[#333A44] transition-colors cursor-pointer flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>Add to Gallery</span>
                  </button>
                </div>
              </div>

              {/* Uploaded Gallery Grid */}
              {formData.galleryImages.length > 0 ? (
                <div className="space-y-2 pt-2 border-t border-[#282B33]">
                  <div className="text-xs font-bold text-gray-300 flex items-center justify-between">
                    <span>Uploaded Gallery Pictures:</span>
                    <span className="text-[11px] text-gray-400">
                      Click "Set as Cover" to select primary thumbnail
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {formData.galleryImages.map((img, idx) => {
                      const isPrimary = formData.imageUrl === img;
                      return (
                        <div
                          key={idx}
                          className={`relative group rounded-lg overflow-hidden border transition-all ${
                            isPrimary
                              ? 'border-[#0284c7] ring-2 ring-[#0284c7]/40'
                              : 'border-[#31353E] hover:border-gray-400'
                          }`}
                        >
                          <div className="h-24 bg-black/40">
                            <img
                              src={img}
                              alt={`Upload ${idx + 1}`}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src =
                                  'https://images.unsplash.com/photo-1578328819058-b69f3a3b0f6b?auto=format&fit=crop&w=400&q=80';
                              }}
                            />
                          </div>

                          {/* Index Badge */}
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-black/70 text-white">
                            #{idx + 1}
                          </span>

                          {/* Primary Cover Badge */}
                          {isPrimary && (
                            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#0284c7] text-white">
                              Cover Image
                            </span>
                          )}

                          {/* Actions on hover */}
                          <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 p-1">
                            {!isPrimary && (
                              <button
                                type="button"
                                onClick={() => handleSetPrimaryImage(img)}
                                className="px-2 py-1 bg-[#0284c7] hover:bg-[#0369a1] text-white text-[10px] font-bold rounded shadow cursor-pointer"
                                title="Set as Cover"
                              >
                                Set Cover
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveGalleryImage(idx)}
                              className="p-1.5 bg-red-600/80 hover:bg-red-600 text-white rounded shadow cursor-pointer"
                              title="Delete this image"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-[#121417] text-center text-xs text-gray-500 border border-[#26282E]">
                  No pictures uploaded yet. Select files or add a URL above.
                </div>
              )}
            </div>

            {/* OPTION 4: ADD DESCRIPTION (ad description) */}
            <div className="bg-[#181A1E] p-4 sm:p-5 rounded-xl border border-[#2B2E35] space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-200 uppercase tracking-wide flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#38bdf8]" />
                  <span>Description / Post Body (বিস্তারিত বিবরণ)</span>
                </label>
                <div className="flex items-center gap-3 text-[11px] text-gray-400 font-mono">
                  <span>
                    Words:{' '}
                    {
                      formData.content
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean).length
                    }
                  </span>
                  <span>•</span>
                  <span>{formData.content.length} characters</span>
                </div>
              </div>

              {/* Formatting Helper Buttons */}
              <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-[#2A2E36]">
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      content: prev.content + '\n• Key Takeaway / Bullet Point',
                    }))
                  }
                  className="px-2.5 py-1 rounded bg-[#22262E] hover:bg-[#2D333E] text-gray-300 text-xs font-medium cursor-pointer"
                >
                  + Add Bullet
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      content:
                        prev.content +
                        '\n\n### Official Statement:\n"Delivering sustainable mining and community partnership across our global footprints."',
                    }))
                  }
                  className="px-2.5 py-1 rounded bg-[#22262E] hover:bg-[#2D333E] text-gray-300 text-xs font-medium cursor-pointer"
                >
                  + Quote Block
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      content:
                        prev.content +
                        '\n\nFor media enquiries or further documentation, please contact the BHP Media Desk at media.relations@bhp.com',
                    }))
                  }
                  className="px-2.5 py-1 rounded bg-[#22262E] hover:bg-[#2D333E] text-gray-300 text-xs font-medium cursor-pointer"
                >
                  + Contact Note
                </button>
              </div>

              <textarea
                rows={11}
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                placeholder="Write full article description, corporate release, operational announcement or report details here..."
                className="w-full bg-[#101114] border border-[#31353E] focus:border-[#0284c7] rounded-lg p-4 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#0284c7] transition-all leading-relaxed font-sans"
              />
            </div>

            {/* OPTION 5: PDF & DOCUMENT PICTURE UPLOAD (pdf pic upload er option) */}
            <div className="bg-[#181A1E] p-4 sm:p-5 rounded-xl border border-[#2B2E35] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-gray-200 uppercase tracking-wide flex items-center gap-1.5">
                  <Paperclip className="w-4 h-4 text-red-400" />
                  <span>
                    PDF & Document Upload (পিডিএফ ও ডকুমেন্ট আপলোড অপশন)
                  </span>
                </label>
                <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30">
                  {formData.attachedDocuments.length} / 8 PDFs Attached
                </span>
              </div>

              {/* Upload Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* PDF File Picker */}
                <div>
                  <input
                    id="posts-pdf-files-upload"
                    type="file"
                    ref={pdfFilesInputRef}
                    multiple
                    accept=".pdf, application/pdf, image/*, .doc, .docx"
                    onChange={handlePdfUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingFiles}
                    onClick={() => pdfFilesInputRef.current?.click()}
                    className={`w-full py-3.5 px-4 rounded-xl border-2 border-dashed border-[#5A3838] hover:border-red-500 bg-gradient-to-br from-[#1C1313] to-[#251616] hover:from-[#251818] hover:to-[#301C1C] flex flex-col items-center justify-center gap-1.5 text-center transition-colors group shadow-sm ${
                      isUploadingFiles ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-full bg-[#351D1D] group-hover:bg-red-500/20 text-red-400 transition-colors">
                        {isUploadingFiles ? (
                          <RotateCcw className="w-4 h-4 animate-spin" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                      </div>
                      <span className="text-xs font-bold text-white group-hover:text-red-400">
                        {isUploadingFiles
                          ? 'Uploading...'
                          : '➕ Add New PDF (নতুন পিডিএফ যোগ করুন)'}
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-400">
                      একাধিক পিডিএফ সিলেক্ট করুন বা Edit অপশন থেকে ৭-৮ টি পর্যন্ত পিডিএফ যোগ করুন
                    </div>
                  </button>
                </div>

                {/* Add PDF by Direct Link */}
                <div className="p-3.5 bg-[#141212] rounded-xl border border-[#352B2B] flex flex-col justify-between gap-2">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-gray-300 block">
                      Or Add PDF / Document by URL
                    </label>
                    <input
                      type="text"
                      value={pdfNameInput}
                      onChange={(e) => setPdfNameInput(e.target.value)}
                      placeholder="Document Name (e.g. Annual_Report.pdf)"
                      className="w-full bg-[#181A1E] border border-[#31353E] rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-red-500"
                    />
                    <input
                      type="url"
                      value={pdfUrlInput}
                      onChange={(e) => setPdfUrlInput(e.target.value)}
                      placeholder="https://.../document.pdf"
                      className="w-full bg-[#181A1E] border border-[#31353E] rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddPdfUrl}
                    className="w-full py-1.5 bg-[#261C1C] hover:bg-[#342424] text-red-200 hover:text-white text-xs font-semibold rounded-lg border border-[#442D2D] transition-colors cursor-pointer flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5 text-red-400" />
                    <span>Attach Document Link</span>
                  </button>
                </div>
              </div>

              {isUploadingFiles && (
                <div className="p-2.5 rounded-lg bg-blue-950/40 border border-blue-800/50 text-blue-200 text-xs flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
                  <span>Uploading file(s)...</span>
                </div>
              )}

              {formUploadError && (
                <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-800/60 text-red-300 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>{formUploadError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormUploadError(null)}
                    className="text-red-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Attached Documents List */}
              {formData.attachedDocuments.length > 0 ? (
                <div className="space-y-2 pt-2 border-t border-[#2B2E35]">
                  <div className="text-xs font-bold text-gray-300">
                    Attached PDF Documents & Scans:
                  </div>
                  <div className="space-y-2">
                    {formData.attachedDocuments.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between p-3 rounded-lg bg-[#121316] border border-[#2C2F36] hover:border-[#3E434D] transition-colors"
                      >
                        <div className="flex items-center gap-3 overflow-hidden">
                          <div
                            className={`p-2 rounded-lg shrink-0 ${
                              doc.type === 'pdf'
                                ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                                : 'bg-[#0284c7]/20 text-[#38bdf8] border border-[#0284c7]/30'
                            }`}
                          >
                            <File className="w-4 h-4" />
                          </div>
                          <div className="overflow-hidden">
                            <div className="text-xs font-bold text-white truncate">
                              {doc.name}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-gray-400 flex-wrap mt-0.5">
                              <span className="uppercase font-mono text-[10px]">{doc.type}</span>
                              <span>•</span>
                              <span>{doc.size}</span>
                              <span>•</span>
                              <span>{doc.uploadDate}</span>
                              <select
                                value={doc.sectionTag || formData.category || 'Work Permit Documents (ওয়ার্ক পারমিট)'}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setFormData((prev) => ({
                                    ...prev,
                                    attachedDocuments: prev.attachedDocuments.map((d) =>
                                      d.id === doc.id ? { ...d, sectionTag: val } : d
                                    ),
                                  }));
                                }}
                                className="bg-[#191C22] border border-[#2D313A] rounded px-1.5 py-0.5 text-[10px] text-amber-300 focus:outline-none"
                              >
                                <option value="Work Permit Documents (ওয়ার্ক পারমিট)">Work Permit</option>
                                <option value="Job Confirmation & Offer Letter (অফার লেটার)">Offer Letter</option>
                                <option value="Biometrics & VFS Global (বায়োমেট্রিক ও ভিএফএস)">Biometrics VFS</option>
                                <option value="Medical Examination (মেডিকেল রিপোর্ট)">Medical Report</option>
                                <option value="Employment Application & Verification">Employment Verification</option>
                                <option value="Visa & Immigration Permits">Visa & Immigration</option>
                                <option value="Other Official Document (অন্যান্য নথি)">Other Document</option>
                              </select>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          {doc.dataUrl && doc.dataUrl !== '#' && (
                            <button
                              type="button"
                              onClick={() => triggerBrowserFileAction(doc.dataUrl, doc.name, 'view')}
                              className="p-1.5 rounded text-gray-400 hover:text-[#38bdf8] hover:bg-[#1E222A] transition-colors cursor-pointer"
                              title="Download or View Document"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveDoc(doc.id)}
                            className="p-1.5 rounded text-gray-400 hover:text-red-400 hover:bg-red-950/30 transition-colors cursor-pointer"
                            title="Remove Document"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-[#121417] text-center text-xs text-gray-500 border border-[#26282E]">
                  No PDF or document files attached yet. Select a file above to attach.
                </div>
              )}
            </div>
          </div>

          {/* Sidebar Column: Publish Box, Category, Badges, Author */}
          <div className="space-y-5">
            {/* Publish Settings Box */}
            <div className="bg-[#181A1E] rounded-xl border border-[#2B2E35] overflow-hidden shadow-sm">
              <div className="px-4 py-3 bg-[#202328] border-b border-[#2B2E35] font-bold text-xs text-white flex items-center justify-between">
                <span>Publish Settings</span>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
              </div>
              <div className="p-4 space-y-3.5 text-xs">
                <div>
                  <label className="text-gray-400 block mb-1 font-semibold">Post Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value as 'Published' | 'Draft' })
                    }
                    className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-white font-semibold focus:outline-none cursor-pointer"
                  >
                    <option value="Published">Published (লাইভ প্রকাশিত)</option>
                    <option value="Draft">Draft (খসড়া হিসেবে সংরক্ষণ)</option>
                  </select>
                </div>

                <div>
                  <label className="text-gray-400 block mb-1 font-semibold">Publication Date</label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-white focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="text-gray-400 block mb-1 font-semibold">Author Name</label>
                  <input
                    type="text"
                    value={formData.author}
                    onChange={(e) => setFormData({ ...formData, author: e.target.value })}
                    className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-gray-400 block mb-1 font-semibold">
                    Tags / Badges (Comma-separated)
                  </label>
                  <input
                    type="text"
                    value={formData.badges}
                    onChange={(e) => setFormData({ ...formData, badges: e.target.value })}
                    placeholder="e.g. NEWS, BHP PRESS, 2026"
                    className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-gray-400 block mb-1 font-semibold">Read Time</label>
                  <input
                    type="text"
                    value={formData.readTime}
                    onChange={(e) => setFormData({ ...formData, readTime: e.target.value })}
                    placeholder="e.g. 4 min read"
                    className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-white focus:outline-none"
                  />
                </div>

                <div className="pt-3 border-t border-[#2A2D33] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="px-3 py-2 text-gray-400 hover:text-white rounded-lg hover:bg-[#25282E] transition-colors cursor-pointer text-xs"
                  >
                    Reset Form
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingPost || isUploadingFiles}
                    className="px-5 py-2.5 bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-60 text-white font-bold rounded-lg transition-all shadow-md cursor-pointer flex items-center gap-1.5"
                  >
                    {isSavingPost ? (
                      <>
                        <RotateCcw className="w-4 h-4 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>{editingPostId ? 'Update Post' : 'Publish Post'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Category Box */}
            <div className="bg-[#181A1E] rounded-xl border border-[#2B2E35] overflow-hidden shadow-sm">
              <div className="px-4 py-3 bg-[#202328] border-b border-[#2B2E35] font-bold text-xs text-white flex items-center justify-between">
                <span>Categories (ক্যাটাগরি)</span>
                <button
                  type="button"
                  onClick={() => onSwitchSubView('categories')}
                  className="text-[11px] text-[#38bdf8] hover:underline cursor-pointer"
                >
                  Manage
                </button>
              </div>
              <div className="p-4 space-y-2 max-h-52 overflow-y-auto">
                {categories.map((cat) => (
                  <label
                    key={cat.id}
                    className="flex items-center gap-2.5 text-xs text-gray-200 cursor-pointer hover:text-white p-1 rounded hover:bg-[#202227]"
                  >
                    <input
                      type="radio"
                      name="post-category"
                      checked={formData.category === cat.name}
                      onChange={() => setFormData({ ...formData, category: cat.name })}
                      className="text-[#0284c7] focus:ring-0"
                    />
                    <span>{cat.name}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Primary Cover Image Preview */}
            <div className="bg-[#181A1E] rounded-xl border border-[#2B2E35] overflow-hidden shadow-sm">
              <div className="px-4 py-3 bg-[#202328] border-b border-[#2B2E35] font-bold text-xs text-white flex items-center justify-between">
                <span>Primary Cover Preview</span>
                <ImageIcon className="w-3.5 h-3.5 text-gray-400" />
              </div>
              <div className="p-4 space-y-3">
                {formData.imageUrl || formData.galleryImages[0] ? (
                  <div className="h-36 rounded-lg overflow-hidden border border-[#31353E] relative group">
                    <img
                      src={formData.imageUrl || formData.galleryImages[0]}
                      alt="Featured Cover"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src =
                          'https://images.unsplash.com/photo-1578328819058-b69f3a3b0f6b?auto=format&fit=crop&w=800&q=80';
                      }}
                    />
                    <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded text-[10px] font-bold bg-black/80 text-white">
                      Selected Cover
                    </div>
                  </div>
                ) : (
                  <div className="h-28 rounded-lg bg-[#121417] border border-dashed border-[#2B2E35] flex items-center justify-center text-xs text-gray-500">
                    No cover image selected
                  </div>
                )}
                <div>
                  <label className="text-[11px] text-gray-400 block mb-1 font-semibold">
                    Direct Cover URL Override
                  </label>
                  <input
                    type="url"
                    value={formData.imageUrl}
                    onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* =========================================================================
          VIEW 2: ALL POSTS TABLE (WITH REF NO, PICS & PDF COUNTS)
         ========================================================================= */}
      {subView === 'all' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-[#181A1E] p-3.5 rounded-xl border border-[#2B2E35] flex flex-wrap items-center justify-between gap-3">
            {/* Search */}
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search posts by title, ref number or author..."
                className="w-full bg-[#101114] border border-[#31353E] rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#0284c7]"
              />
            </div>

            {/* Category Filter */}
            <div className="flex items-center gap-2">
              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-xs text-white focus:outline-none cursor-pointer"
              >
                <option value="all">All Categories ({categories.length})</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-xs text-white focus:outline-none cursor-pointer"
              >
                <option value="all">All Statuses</option>
                <option value="Published">Published Only</option>
                <option value="Draft">Drafts Only</option>
              </select>

              {posts.length > 0 && (
                <button
                  type="button"
                  onClick={handleDeleteAllPosts}
                  className="px-3 py-2 bg-red-950/40 hover:bg-red-900/60 text-red-300 hover:text-white border border-red-800/50 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ml-auto"
                  title="Delete all posts completely"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-400" />
                  <span>Delete All Posts (সব মুছুন)</span>
                </button>
              )}
            </div>
          </div>

          {/* Posts Table */}
          <div className="bg-[#181A1E] rounded-xl border border-[#2B2E35] overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-gray-300">
                <thead className="bg-[#1F2227] text-gray-400 uppercase font-bold text-[11px] border-b border-[#2C2F36]">
                  <tr>
                    <th className="py-3 px-4">Title & Ref Number</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Attachments</th>
                    <th className="py-3 px-4">Author</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#26282E]">
                  {filteredPosts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-gray-400">
                        No posts found matching your search.
                      </td>
                    </tr>
                  ) : (
                    filteredPosts.map((post) => {
                      const picCount = post.galleryImages?.length || (post.imageUrl ? 1 : 0);
                      const docCount = post.attachedDocuments?.length || 0;

                      return (
                        <tr key={post.id} className="hover:bg-[#1E2126] transition-colors group">
                          {/* Title & Preview */}
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-14 h-11 rounded-md overflow-hidden bg-black/40 border border-[#31353E] shrink-0 relative">
                                <img
                                  src={post.imageUrl || post.galleryImages?.[0]}
                                  alt={post.title}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src =
                                      'https://images.unsplash.com/photo-1578328819058-b69f3a3b0f6b?auto=format&fit=crop&w=120&q=80';
                                  }}
                                />
                              </div>
                              <div className="space-y-1">
                                <div className="font-semibold text-white text-xs group-hover:text-[#38bdf8] transition-colors line-clamp-1">
                                  {post.title}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                  {post.refNumber && (
                                    <span className="font-mono text-[#38bdf8] bg-[#0284c7]/15 px-1.5 py-0.2 rounded text-[10px] font-semibold border border-[#0284c7]/30">
                                      #{post.refNumber}
                                    </span>
                                  )}
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                                      post.status === 'Published'
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                    }`}
                                  >
                                    {post.status}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Category */}
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded bg-[#272B33] text-[#38bdf8] font-medium text-[11px]">
                              {post.category}
                            </span>
                          </td>

                          {/* Attachments: Pictures and PDF badges */}
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5">
                              {picCount > 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1A222E] text-[#38bdf8] text-[10px] font-semibold border border-[#2B3B52]">
                                  <ImageIcon className="w-3 h-3" />
                                  <span>{picCount} Pics</span>
                                </span>
                              )}
                              {docCount > 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#2B1B1B] text-red-300 text-[10px] font-semibold border border-[#4D2E2E]">
                                  <FileText className="w-3 h-3" />
                                  <span>{docCount} PDF</span>
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Author */}
                          <td className="py-3 px-4 text-gray-300 font-medium">
                            <div className="flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-gray-400" />
                              <span className="truncate max-w-[120px]">{post.author}</span>
                            </div>
                          </td>

                          {/* Date */}
                          <td className="py-3 px-4 text-gray-400 font-mono text-[11px]">
                            {post.date}
                          </td>

                          {/* Actions */}
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenQuickAddPdf(post)}
                                className="px-2 py-1 rounded bg-[#0284c7]/20 hover:bg-[#0284c7] text-[#38bdf8] hover:text-white border border-[#0284c7]/40 text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-xs active:scale-95"
                                title="Add New PDF to this client post"
                              >
                                <Plus className="w-3 h-3" />
                                <span>+ PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setPreviewingPost(post)}
                                className="p-1.5 rounded text-gray-400 hover:text-[#38bdf8] hover:bg-[#2C3038] transition-colors cursor-pointer"
                                title="View details"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(post)}
                                className="p-1.5 rounded text-gray-400 hover:text-white hover:bg-[#2C3038] transition-colors cursor-pointer"
                                title="Edit post"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePost(post.id, post.title)}
                                className="p-1.5 rounded text-gray-400 hover:text-red-400 hover:bg-red-950/30 transition-colors cursor-pointer"
                                title="Delete post"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          VIEW 3: CATEGORIES MANAGEMENT
         ========================================================================= */}
      {subView === 'categories' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Left Column: Add New Category Form */}
          <div className="bg-[#181A1E] p-5 rounded-xl border border-[#2B2E35] space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-[#38bdf8]" />
              <span>Add New Category</span>
            </h3>

            <form onSubmit={handleSaveCategory} className="space-y-3.5 text-xs">
              <div>
                <label className="text-gray-300 font-semibold block mb-1">
                  Name <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={catFormData.name}
                  onChange={(e) => setCatFormData({ ...catFormData, name: e.target.value })}
                  placeholder="e.g. Clean Energy Transition"
                  className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#0284c7]"
                />
                <span className="text-[10px] text-gray-500 block mt-1">
                  The name is how it appears on your site.
                </span>
              </div>

              <div>
                <label className="text-gray-300 font-semibold block mb-1">Slug</label>
                <input
                  type="text"
                  value={catFormData.slug}
                  onChange={(e) => setCatFormData({ ...catFormData, slug: e.target.value })}
                  placeholder="e.g. clean-energy-transition"
                  className="w-full bg-[#101114] border border-[#31353E] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#0284c7]"
                />
                <span className="text-[10px] text-gray-500 block mt-1">
                  URL-friendly version of the name (lowercase, hyphens).
                </span>
              </div>

              <div>
                <label className="text-gray-300 font-semibold block mb-1">Description</label>
                <textarea
                  rows={3}
                  value={catFormData.description}
                  onChange={(e) => setCatFormData({ ...catFormData, description: e.target.value })}
                  placeholder="Brief description of this topic category..."
                  className="w-full bg-[#101114] border border-[#31353E] rounded-lg p-2.5 text-white focus:outline-none focus:border-[#0284c7]"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-[#0284c7] hover:bg-[#0369a1] text-white font-bold rounded-lg transition-all shadow cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Add New Category</span>
              </button>
            </form>
          </div>

          {/* Right Column: Categories Table */}
          <div className="md:col-span-2 bg-[#181A1E] rounded-xl border border-[#2B2E35] overflow-hidden">
            <div className="px-5 py-3.5 bg-[#1F2227] border-b border-[#2C2F36] flex items-center justify-between">
              <span className="text-xs font-bold text-white uppercase tracking-wider">
                Existing Categories ({categories.length})
              </span>
              <span className="text-[11px] text-gray-400">Total taxonomy topics</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-gray-300">
                <thead className="bg-[#141517] text-gray-400 uppercase font-bold text-[10px] border-b border-[#26282E]">
                  <tr>
                    <th className="py-2.5 px-4">Name</th>
                    <th className="py-2.5 px-4">Slug</th>
                    <th className="py-2.5 px-4">Description</th>
                    <th className="py-2.5 px-4 text-center">Posts Count</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#26282E]">
                  {categories.map((cat) => {
                    const postCount = posts.filter((p) => p.category === cat.name).length;
                    return (
                      <tr key={cat.id} className="hover:bg-[#1E2126] transition-colors">
                        <td className="py-3 px-4 font-semibold text-white">
                          <div className="flex items-center gap-2">
                            <Tag className="w-3.5 h-3.5 text-amber-400" />
                            <span>{cat.name}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-gray-400 text-[11px]">
                          {cat.slug}
                        </td>
                        <td className="py-3 px-4 text-gray-400 text-[11px] max-w-[200px] truncate">
                          {cat.description}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-bold text-[#38bdf8]">
                          {postCount}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(cat.id, cat.name)}
                            className="p-1.5 rounded text-gray-400 hover:text-red-400 hover:bg-red-950/30 transition-colors cursor-pointer"
                            title="Delete category"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PREVIEW POST MODAL (CLEAN FULL PDF & DOSSIER VIEWER)
         ========================================================================= */}
      {previewingPost && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#17181B] border border-[#3A3F4C] text-white w-full max-w-5xl rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden relative">
            <div className="flex items-center justify-between border-b border-[#2C303B] px-4 sm:px-6 py-4 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-5 h-5 text-[#38bdf8] shrink-0" />
                <h4 className="font-bold text-sm sm:text-base text-white truncate">
                  Post Document & Dossier Preview ({previewingPost.refNumber || previewingPost.title})
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setPreviewingPost(null)}
                className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-[#252830] transition-colors cursor-pointer shrink-0"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
              <FullPdfDocumentViewer
                document={postToUnifiedDoc(previewingPost, 'australia')}
                onClose={() => setPreviewingPost(null)}
              />
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          QUICK ADD PDF MODAL (WITH SECTION SELECTION FOR CLIENT)
         ========================================================================= */}
      {quickPostDoc && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#17181B] border border-[#3A3F4C] text-white w-full max-w-xl rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden relative">
            <div className="flex items-center justify-between border-b border-[#2C303B] px-5 sm:px-7 py-4 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-[#0284c7]/20 text-[#38bdf8]">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-base text-white">
                    Add New PDF (নতুন পিডিএফ যোগ করুন)
                  </h4>
                  <p className="text-xs text-gray-400">
                    Client: <strong className="text-white">{quickPostDoc.candidateName || quickPostDoc.title}</strong> · Ref: <strong className="text-amber-400 font-mono">#{quickPostDoc.refNumber}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickPostDoc(null);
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
                <span className="text-[10px] uppercase font-bold text-gray-400 block">Candidate / Title</span>
                <span className="font-bold text-white text-sm">{quickPostDoc.candidateName || quickPostDoc.title}</span>
                {quickPostDoc.passportNumber && (
                  <span className="text-gray-400 block text-[11px]">Passport: {quickPostDoc.passportNumber}</span>
                )}
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-gray-400 block">Locked Reference Number</span>
                <span className="font-mono font-bold text-[#38bdf8] text-sm">
                  #{quickPostDoc.refNumber}
                </span>
                <span className="text-[10px] text-emerald-400 font-semibold block">✓ Auto-tied to this ID</span>
              </div>
            </div>

            {/* Section Selection */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-white flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>Select Display Section (কোন সেকশনে পিডিএফটি দেখাবে নির্বাচন করুন):</span>
              </label>
              <select
                value={quickSectionTag}
                onChange={(e) => setQuickSectionTag(e.target.value)}
                className="w-full bg-[#111316] border border-[#2D313A] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#0284c7] cursor-pointer font-medium"
              >
                <option value="Work Permit Documents (ওয়ার্ক পারমিট)">Work Permit Documents (ওয়ার্ক পারমিট)</option>
                <option value="Job Confirmation & Offer Letter (অফার লেটার)">Job Confirmation & Offer Letter (অফার লেটার)</option>
                <option value="Biometrics & VFS Global (বায়োমেট্রিক ও ভিএফএস)">Biometrics & VFS Global (বায়োমেট্রিক ও ভিএফএস)</option>
                <option value="Medical Examination (মেডিকেল রিপোর্ট)">Medical Examination (মেডিকেল রিপোর্ট)</option>
                <option value="Visa Grant Authorization (ভিসা অনুমোদন)">Visa Grant Authorization (ভিসা অনুমোদন)</option>
                <option value="Identity & Passport Dossier (আইডেন্টিটি রেকর্ড)">Identity & Passport Dossier (আইডেন্টিটি রেকর্ড)</option>
                <option value="Employment Agreement & Contract (চুক্তিপত্র)">Employment Agreement & Contract (চুক্তিপত্র)</option>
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
                  className="w-full mt-2 bg-[#111316] border border-[#2D313A] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#0284c7]"
                />
              )}
            </div>

            {/* Set as Primary toggle */}
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#111316] border border-[#262A34] cursor-pointer hover:border-[#353A48] transition-colors">
              <input
                type="checkbox"
                checked={quickIsPrimary}
                onChange={(e) => setQuickIsPrimary(e.target.checked)}
                className="w-4 h-4 accent-[#0284c7] rounded cursor-pointer"
              />
              <div className="text-xs">
                <span className="font-bold text-white block">
                  Set as Primary View (ওপরে মূল পিডিএফ হিসেবে সরাসরি দেখান)
                </span>
                <span className="text-gray-400 text-[11px]">
                  সার্চ রেজাল্টে সবার ওপরে এই পিডিএফটি পূর্ণ পর্দায় দেখাবে, বাকিগুলো নিচে গ্যালারিতে থাকবে।
                </span>
              </div>
            </label>

            {/* File Upload Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-white flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>Select PDF or Document Files (এক বা একাধিক পিডিএফ ফাইল সিলেক্ট করুন):</span>
              </label>

              <input
                type="file"
                ref={quickFileInputRef}
                multiple
                accept=".pdf, application/pdf, image/*"
                onChange={handleQuickFileSelect}
                className="hidden"
                id="quick-post-pdf-file-input"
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
                className="block border-2 border-dashed border-[#343946] hover:border-[#0284c7]/60 bg-[#111316] hover:bg-[#15181E] rounded-xl p-5 text-center cursor-pointer transition-colors space-y-2"
              >
                <div className="w-10 h-10 mx-auto rounded-full bg-[#0284c7]/10 text-[#38bdf8] flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <div className="text-xs font-bold text-white">
                  Click to Choose PDF / Scan Files (কম্পিউটার বা ফোন থেকে ফাইল বাছুন)
                </div>
                <div className="text-[11px] text-gray-400">
                  সাপোর্ট করে: PDF, JPG, PNG (একাধিক ফাইল একবারে সিলেক্ট করতে পারবেন)
                </div>
              </div>

              {/* Selected Files Preview */}
              {quickSelectedFiles.length > 0 && (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 pt-1">
                  {quickSelectedFiles.map((file, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-2.5 rounded-lg bg-[#111316] border border-[#262A34] text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-[#38bdf8] shrink-0" />
                        <span className="font-semibold text-white truncate max-w-xs">{file.name}</span>
                        <span className="text-[10px] text-gray-400 font-mono shrink-0">({file.size})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveQuickSelectedFile(idx)}
                        className="text-gray-400 hover:text-red-400 p-1 rounded cursor-pointer"
                        title="Remove"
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
                {shouldOfferVerify(quickUploadError) && (
                  <button
                    type="button"
                    onClick={handleInlineVerify}
                    disabled={isVerifyingInline}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>
                      {isVerifyingInline
                        ? 'Verifying...'
                        : 'Verify Admin Email'}
                    </span>
                  </button>
                )}
              </div>
            )}

            {quickUploadStatus && !quickUploadError && (
              <div className="p-3 rounded-xl bg-sky-950/50 border border-sky-500/40 text-xs text-sky-200 flex items-center gap-2 font-semibold">
                <RotateCcw className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
                <span>{quickUploadStatus}</span>
              </div>
            )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 px-5 sm:px-7 py-4 border-t border-[#2C303B] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setQuickPostDoc(null);
                  setQuickSelectedFiles([]);
                  setQuickUploadError(null);
                  setQuickUploadStatus(null);
                }}
                disabled={isUploadingQuickPdf}
                className="px-4 py-2 bg-[#252830] hover:bg-[#323640] text-gray-300 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                Cancel (বাতিল)
              </button>

              <button
                type="button"
                onClick={handleSaveQuickAddPdf}
                disabled={isUploadingQuickPdf || quickSelectedFiles.length === 0}
                className="px-5 py-2.5 bg-gradient-to-r from-[#0284c7] to-[#0369a1] hover:from-[#0369a1] hover:to-[#0284c7] disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors flex items-center gap-2 shadow-lg shadow-[#0284c7]/30"
              >
                {isUploadingQuickPdf ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                    <span>{quickUploadStatus || 'Saving to Database...'}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Upload & Save to Central Database (ডাটাবেসে সেভ করুন)</span>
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
