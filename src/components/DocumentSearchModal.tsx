import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  X,
  AlertCircle,
  ShieldCheck,
  FileText,
  RotateCcw,
  Copy,
  Check,
  Eye,
  Calendar,
  User,
  Tag,
  Paperclip,
  Image as ImageIcon,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { DocumentMenuItem } from '../data/menuNavigationItems';
import { ApplicantProfile } from '../types/portal';
import { AdminPost, AttachedDoc } from '../types';
import { getStoredAdminPosts, findAdminPostByQuery, syncAdminPostsFromServer } from '../utils/postsStorage';
import { getStoredCanadaDocuments, searchCanadaDocument, syncCanadaDocumentsFromServer } from '../utils/canadaStorage';
import {
  FullPdfDocumentViewer,
  UnifiedDocumentData,
  postToUnifiedDoc,
  profileToUnifiedDoc,
  canadaRecordToUnifiedDoc,
} from './FullPdfDocumentViewer';
import { PdfCanvasRenderer } from './PdfCanvasRenderer';
import { searchUniversalDocument, searchUniversalDocumentAsync } from '../utils/universalSearch';
import {
  isFirestoreBlobUrl,
  resolveFileUrlForDisplay,
  triggerBrowserFileAction,
} from '../utils/fileUpload';

const ResolvedPreviewImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className }) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>(() =>
    src && !isFirestoreBlobUrl(src) ? src : ''
  );

  useEffect(() => {
    let active = true;
    if (!src) {
      setResolvedSrc('');
      return;
    }
    if (!isFirestoreBlobUrl(src)) {
      setResolvedSrc(src);
      return;
    }
    resolveFileUrlForDisplay(src)
      .then((url) => {
        if (active && url) setResolvedSrc(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [src]);

  if (!resolvedSrc) {
    return <div className="py-12 text-xs text-gray-400">Loading image...</div>;
  }
  return <img src={resolvedSrc} alt={alt} className={className} />;
};

interface DocumentSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeItem: DocumentMenuItem | null;
  initialQuery?: string;
  preserveSerialOrder?: boolean;
}

export const DocumentSearchModal: React.FC<DocumentSearchModalProps> = ({
  isOpen,
  onClose,
  activeItem,
  initialQuery = '',
  preserveSerialOrder = false,
}) => {
  const [query, setQuery] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [matchedUniversalDoc, setMatchedUniversalDoc] = useState<UnifiedDocumentData | null>(null);
  const [matchedAdminPost, setMatchedAdminPost] = useState<AdminPost | null>(null);
  const [matchedProfile, setMatchedProfile] = useState<ApplicantProfile | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  // Synced admin posts in memory from Firestore
  const [adminPosts, setAdminPosts] = useState<AdminPost[]>([]);

  // PDF & Document Preview Modal State with Zoom
  const [previewingDoc, setPreviewingDoc] = useState<AttachedDoc | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(100);
  const [previewMaximized, setPreviewMaximized] = useState<boolean>(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef<number>(0);
  const lastExecutedQueryRef = useRef<string>('');

  // Load and subscribe to admin posts & Canada document updates
  useEffect(() => {
    const loadPosts = () => {
      const posts = getStoredAdminPosts();
      setAdminPosts(posts);
    };

    loadPosts();

    const handlePostsUpdated = () => {
      loadPosts();
      if (hasSearched && query.trim()) {
        const refreshed = searchUniversalDocument(query);
        if (refreshed) {
          setMatchedUniversalDoc(refreshed.document);
          if (refreshed.source === 'australia') setMatchedAdminPost(refreshed.rawRecord);
        }
      }
    };

    window.addEventListener('bhp_posts_updated', handlePostsUpdated);
    window.addEventListener('bhp_canada_documents_updated', handlePostsUpdated);
    window.addEventListener('storage', handlePostsUpdated);

    return () => {
      window.removeEventListener('bhp_posts_updated', handlePostsUpdated);
      window.removeEventListener('bhp_canada_documents_updated', handlePostsUpdated);
      window.removeEventListener('storage', handlePostsUpdated);
    };
  }, [hasSearched, query]);

  // When activeItem changes or modal opens, reset search cleanly (never auto-search sampleValue)
  useEffect(() => {
    if (isOpen) {
      const fresh = getStoredAdminPosts();
      setAdminPosts(fresh);
      syncAdminPostsFromServer().then((posts) => setAdminPosts(posts)).catch(() => {});
      syncCanadaDocumentsFromServer().catch(() => {});
      setPreviewingDoc(null);
      setPreviewZoom(100);
      setPreviewMaximized(false);

      const explicitQuery = (initialQuery || '').trim();
      if (explicitQuery) {
        setQuery(explicitQuery);
        handleSearch(explicitQuery);
      } else {
        searchSeqRef.current++;
        lastExecutedQueryRef.current = '';
        setQuery('');
        setHasSearched(false);
        setMatchedUniversalDoc(null);
        setMatchedAdminPost(null);
        setMatchedProfile(null);
        setTimeout(() => inputRef.current?.focus(), 80);
      }
    } else {
      searchSeqRef.current++;
      lastExecutedQueryRef.current = '';
    }
  }, [isOpen, activeItem, initialQuery]);

  // Auto-search as customer types their reference number or ID (debounced 260ms)
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) {
      if (trimmed.length === 0 && hasSearched) {
        searchSeqRef.current++;
        lastExecutedQueryRef.current = '';
        setHasSearched(false);
        setMatchedUniversalDoc(null);
        setMatchedAdminPost(null);
        setMatchedProfile(null);
      }
      return;
    }

    if (trimmed === lastExecutedQueryRef.current) {
      return;
    }

    const timer = setTimeout(() => {
      handleSearch(trimmed);
    }, 260);

    return () => clearTimeout(timer);
  }, [query, isOpen]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewingDoc !== null) {
          setPreviewingDoc(null);
        } else {
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, previewingDoc]);

  const handleZoomIn = () => {
    setPreviewZoom((prev) => Math.min(prev + 25, 300));
  };

  const handleZoomOut = () => {
    setPreviewZoom((prev) => Math.max(prev - 25, 50));
  };

  const handleZoomReset = () => {
    setPreviewZoom(100);
  };

  const handleOpenDocPreview = (doc: AttachedDoc) => {
    setPreviewingDoc(doc);
    setPreviewZoom(100);
    setPreviewMaximized(false);
  };

  const handleOpenImagePreview = (imgUrl: string, idx: number) => {
    setPreviewingDoc({
      id: `gallery-img-${idx}`,
      name: `${matchedUniversalDoc?.title || matchedAdminPost?.title || 'Document'} - Photo #${idx + 1}`,
      size: 'High Resolution',
      type: 'image',
      dataUrl: imgUrl,
      uploadDate: matchedUniversalDoc?.issueDate || matchedAdminPost?.date || 'Current',
    });
    setPreviewZoom(100);
    setPreviewMaximized(false);
  };

  if (!isOpen || !activeItem) return null;

  const handleSearch = async (overrideQuery?: string) => {
    const searchTerm = (overrideQuery !== undefined ? overrideQuery : query).trim();
    if (!searchTerm) return;

    const seq = ++searchSeqRef.current;
    const isNewTerm = searchTerm !== lastExecutedQueryRef.current;
    lastExecutedQueryRef.current = searchTerm;

    setIsSearching(true);
    setHasSearched(true);
    setSearchError(null);
    if (isNewTerm) {
      setMatchedUniversalDoc(null);
      setMatchedAdminPost(null);
      setMatchedProfile(null);
    }

    try {
      // 1. Live Firestore query: where("reference_no", "==", searchTerm) without login
      const result = await searchUniversalDocumentAsync(
        searchTerm,
        preserveSerialOrder ? undefined : (activeItem.mainTitle || activeItem.id),
        preserveSerialOrder ? undefined : 'australia'
      );
      if (seq !== searchSeqRef.current) return;
      if (result) {
        setMatchedUniversalDoc(result.document);
        if (result.source === 'australia') {
          setMatchedAdminPost(result.rawRecord);
        } else if (result.source === 'portal') {
          setMatchedProfile(result.rawRecord);
        }
        return;
      }

      // 2. Fallback to in-memory synced records
      const immediate = searchUniversalDocument(searchTerm);
      if (seq !== searchSeqRef.current) return;
      if (immediate) {
        setMatchedUniversalDoc(immediate.document);
        if (immediate.source === 'australia') {
          setMatchedAdminPost(immediate.rawRecord);
        } else if (immediate.source === 'portal') {
          setMatchedProfile(immediate.rawRecord);
        }
        return;
      }

      // 3. Fallback direct match in Australia posts
      const freshPosts = getStoredAdminPosts();
      setAdminPosts(freshPosts);
      const directPost = findAdminPostByQuery(searchTerm, freshPosts);
      if (directPost) {
        setMatchedAdminPost(directPost);
        setMatchedUniversalDoc(postToUnifiedDoc(directPost, 'australia'));
        return;
      }

      // 4. Fallback direct match in Canada documents
      const directCa = searchCanadaDocument(searchTerm);
      if (directCa) {
        setMatchedUniversalDoc(canadaRecordToUnifiedDoc(directCa));
        return;
      }
    } catch (err: any) {
      console.warn('Search execution error:', err);
      if (seq === searchSeqRef.current) {
        setSearchError(err?.message || 'Unable to query Firestore database. Please try again.');
      }
    } finally {
      if (seq === searchSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleCopyRef = (refNum: string) => {
    navigator.clipboard.writeText(refNum);
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

  const handleApplySample = (sampleVal?: string) => {
    const val = sampleVal || activeItem.sampleValue;
    setQuery(val);
    handleSearch(val);
  };

  const handleReset = () => {
    searchSeqRef.current++;
    lastExecutedQueryRef.current = '';
    setQuery('');
    setHasSearched(false);
    setMatchedUniversalDoc(null);
    setMatchedAdminPost(null);
    setMatchedProfile(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  // If a document has matched, directly show FullPdfDocumentViewer in full screen mode as requested
  if (hasSearched && matchedUniversalDoc) {
    return (
      <FullPdfDocumentViewer
        document={matchedUniversalDoc}
        targetSectionTag={preserveSerialOrder ? undefined : (activeItem.mainTitle || activeItem.subMenu)}
        defaultFullScreen={true}
        onSearchAnother={handleReset}
        onClose={onClose}
      />
    );
  }

  return (
    <>
      <div
        id="doc-search-modal-backdrop"
        className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center pt-10 sm:pt-14 px-3 sm:px-6 overflow-y-auto"
        onClick={onClose}
      >
        <div
          id="doc-search-modal-container"
          className="w-full max-w-4xl bg-[#17181B] rounded-2xl border border-[#2D3036] shadow-2xl overflow-hidden mb-12 relative"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header Bar */}
          <div className="bg-[#1F2228] px-5 py-4 border-b border-[#2C3038] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 overflow-hidden">
              <div className="p-2 rounded-xl bg-[#F25C05]/15 text-[#F25C05] border border-[#F25C05]/30 shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="overflow-hidden">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#FF8E4D] uppercase tracking-wider">
                    {activeItem.mainTitle}
                  </span>
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30">
                    Live DVS Search
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-white truncate mt-0.5">
                  {activeItem.fieldLabel} Verification Search
                </h2>
              </div>
            </div>

            <button
              id="doc-search-modal-close"
              type="button"
              onClick={onClose}
              className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-[#2B2F38] transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Search Box Form */}
          <div className="p-5 sm:p-6 space-y-6">
            <div className="space-y-2">
              <label
                htmlFor="doc-search-input"
                className="block text-xs font-bold uppercase tracking-wider text-gray-300"
              >
                Enter {activeItem.fieldLabel} / Reference Number / ID:
              </label>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSearch();
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-5 h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={inputRef}
                    id="doc-search-input"
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Enter Reference Number or ID..."
                    className="w-full bg-[#121316] border-2 border-[#FF5500] rounded-xl pl-11 pr-10 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#FF5500] transition-all font-mono"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white p-1 cursor-pointer"
                      aria-label="Clear"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!query.trim() || isSearching}
                  className="px-6 py-3 bg-[#FF5500] hover:bg-[#E64200] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-md"
                >
                  {isSearching ? (
                    <span>Searching...</span>
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      <span>Search Document</span>
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* =========================================================================
                RESULT VIEW: MATCHED OFFICIAL PDF DOCUMENT
               ========================================================================= */}
            {hasSearched && matchedUniversalDoc && (
              <div className="pt-2">
                <FullPdfDocumentViewer
                  document={matchedUniversalDoc}
                  targetSectionTag={preserveSerialOrder ? undefined : (activeItem.mainTitle || activeItem.subMenu)}
                  onSearchAnother={handleReset}
                  onClose={onClose}
                />
              </div>
            )}

            {/* =========================================================================
                RESULT VIEW: ERROR OR NOT FOUND
               ========================================================================= */}
            {searchError && (
              <div className="bg-red-950/50 border border-red-500/40 rounded-xl p-4 text-center space-y-1.5">
                <AlertTriangle className="w-6 h-6 text-red-400 mx-auto" />
                <p className="text-xs text-red-200 font-semibold">{searchError}</p>
              </div>
            )}

            {hasSearched && !isSearching && !searchError && !matchedUniversalDoc && (
              <div className="bg-[#1F1915] border border-[#4A2B18] rounded-xl p-5 text-center space-y-3">
                <AlertCircle className="w-8 h-8 text-[#FF8E4D] mx-auto" />
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">
                    No Record Found for "{query}"
                  </h3>
                  <p className="text-xs text-gray-300 max-w-md mx-auto">
                    No official record or document was found matching "{query}". Please check that your reference number or ID was typed correctly.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* =========================================================================
          PDF & DOCUMENT PREVIEW MODAL WITH INTERACTIVE ZOOM CONTROLS
         ========================================================================= */}
      {previewingDoc && (
        <div
          id="pdf-preview-modal"
          className="fixed inset-0 z-60 bg-black/90 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
          onClick={() => setPreviewingDoc(null)}
        >
          <div
            className={`w-full ${
              previewMaximized ? 'max-w-[97vw] h-[94vh]' : 'max-w-4xl max-h-[90vh]'
            } bg-[#181A1D] border border-[#31353E] rounded-2xl shadow-2xl overflow-hidden flex flex-col transition-all duration-200 relative`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header with Zoom Controls */}
            <div className="px-4 py-3 bg-[#202328] border-b border-[#2C3038] flex flex-wrap items-center justify-between gap-3 relative z-20">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <div className="p-2 rounded-lg bg-red-500/20 text-red-400 shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="overflow-hidden">
                  <h4 className="text-sm font-bold text-white truncate">{previewingDoc.name}</h4>
                  <div className="flex items-center gap-2 text-[11px] text-gray-400 font-mono">
                    <span className="uppercase text-red-400 font-bold">{previewingDoc.type}</span>
                    <span>•</span>
                    <span>{previewingDoc.size}</span>
                  </div>
                </div>
              </div>

              {/* PDF & Image Zoom Toolbar */}
              <div className="flex items-center gap-1.5 sm:gap-2">
                {/* Zoom Out Button */}
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={previewZoom <= 50}
                  className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-[#272B33] hover:bg-[#343A45] disabled:opacity-40 disabled:cursor-not-allowed text-gray-200 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer border border-[#383E4B]"
                  title="Zoom Out (-25%)"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>

                {/* Current Zoom Badge */}
                <span className="px-2.5 py-1 text-xs font-mono font-bold text-white bg-[#101215] rounded-md border border-[#2D333E] min-w-[52px] text-center">
                  {previewZoom}%
                </span>

                {/* Zoom In Button */}
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={previewZoom >= 300}
                  className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-[#272B33] hover:bg-[#343A45] disabled:opacity-40 disabled:cursor-not-allowed text-gray-200 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer border border-[#383E4B]"
                  title="Zoom In (+25%)"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>

                {/* Reset Zoom */}
                <button
                  type="button"
                  onClick={handleZoomReset}
                  className="px-2 py-1.5 rounded-lg bg-[#272B33] hover:bg-[#343A45] text-gray-300 hover:text-white text-xs font-medium hidden sm:flex items-center gap-1 transition-colors cursor-pointer border border-[#383E4B]"
                  title="Reset to 100%"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>100%</span>
                </button>

                <div className="h-5 w-[1px] bg-[#343A45] mx-0.5 hidden sm:block" />

                {/* Maximize / Fullscreen Toggle */}
                <button
                  type="button"
                  onClick={() => setPreviewMaximized(!previewMaximized)}
                  className="p-1.5 rounded-lg bg-[#272B33] hover:bg-[#343A45] text-gray-300 hover:text-white transition-colors cursor-pointer border border-[#383E4B]"
                  title={previewMaximized ? 'Restore Normal View' : 'Maximize View'}
                >
                  {previewMaximized ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>

                {/* Open in New Window/Tab */}
                {previewingDoc.dataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBrowserFileAction(
                        previewingDoc.dataUrl,
                        previewingDoc.name || 'Document.pdf',
                        'view'
                      )
                    }
                    className="p-1.5 rounded-lg bg-[#272B33] hover:bg-[#343A45] text-gray-300 hover:text-white transition-colors cursor-pointer border border-[#383E4B]"
                    title="Open Document in Fullscreen / New Tab"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </button>
                )}

                {/* Close Button */}
                <button
                  type="button"
                  onClick={() => setPreviewingDoc(null)}
                  className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-[#2C3038] cursor-pointer ml-1"
                  aria-label="Close Preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Document Content View with Zoom Capability */}
            <div className="p-3 sm:p-4 flex-1 overflow-auto flex flex-col space-y-3 relative z-20">
              {previewingDoc.dataUrl &&
              (previewingDoc.dataUrl.startsWith('data:image') || previewingDoc.type === 'image') ? (
                /* Image View with smooth zoom scaling */
                <div className="flex-1 w-full overflow-auto bg-[#0a0b0d] rounded-xl flex items-center justify-center p-4 min-h-[50vh] border border-[#252830]">
                  <div
                    style={{
                      transform: `scale(${previewZoom / 100})`,
                      transformOrigin: 'center center',
                      transition: 'transform 0.15s ease-out',
                    }}
                    className="max-w-full flex justify-center cursor-zoom-in"
                    onClick={handleZoomIn}
                    title="Click picture to zoom in"
                  >
                    <ResolvedPreviewImage
                      src={previewingDoc.dataUrl}
                      alt={previewingDoc.name}
                      className={previewMaximized ? 'max-h-[78vh] object-contain rounded-lg shadow-2xl' : 'max-h-[62vh] object-contain rounded-lg shadow-2xl'}
                    />
                  </div>
                </div>
              ) : previewingDoc.dataUrl &&
                (previewingDoc.dataUrl.startsWith('data:application/pdf') ||
                  previewingDoc.dataUrl.includes('.pdf') ||
                  isFirestoreBlobUrl(previewingDoc.dataUrl) ||
                  previewingDoc.type === 'pdf') ? (
                /* PDF Canvas View - works on iPhone, Android, and Desktop */
                <div className="flex-1 w-full overflow-auto bg-[#0a0b0d] rounded-xl flex items-start justify-center p-2 min-h-[50vh] border border-[#252830]">
                  <div className="w-full">
                    <PdfCanvasRenderer
                      dataUrl={previewingDoc.dataUrl}
                      docName={previewingDoc.name}
                      zoom={previewZoom}
                    />
                  </div>
                </div>
              ) : (
                /* Fallback preview view */
                <div className="p-8 text-center bg-[#121316] rounded-xl border border-[#272A30] space-y-4 my-auto">
                  <div className="w-16 h-16 rounded-2xl bg-red-500/20 text-red-400 mx-auto flex items-center justify-center border border-red-500/30">
                    <FileText className="w-8 h-8" />
                  </div>
                  <div>
                    <h5 className="text-base font-bold text-white mb-1">{previewingDoc.name}</h5>
                    <p className="text-xs text-gray-400 max-w-md mx-auto">
                      Official document verified via BHP Registry.
                    </p>
                  </div>
                  {previewingDoc.dataUrl && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          triggerBrowserFileAction(
                            previewingDoc.dataUrl,
                            previewingDoc.name || 'Document.pdf',
                            'view'
                          )
                        }
                        className="inline-flex items-center gap-2 px-4 py-2 bg-[#F25C05] hover:bg-[#D94F04] text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Open Document Directly</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Zoom & Navigation Footer */}
              <div className="px-3 py-2 rounded-xl bg-[#121316] border border-[#26282E] flex flex-wrap items-center justify-between text-xs text-gray-400 gap-2">
                <span className="flex items-center gap-1.5 text-gray-300">
                  <span>Zoom Level:</span>
                  <strong className="text-white font-mono">{previewZoom}%</strong>
                  <span className="text-gray-500 hidden sm:inline">(Use +/- buttons to adjust zoom)</span>
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleZoomReset}
                    className="hover:text-white transition-colors cursor-pointer text-[11px]"
                  >
                    Reset (100%)
                  </button>
                  {previewingDoc.dataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        triggerBrowserFileAction(
                          previewingDoc.dataUrl,
                          previewingDoc.name || 'Document.pdf',
                          'view'
                        )
                      }
                      className="hover:text-[#38bdf8] transition-colors cursor-pointer text-[11px] flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Full Window</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
