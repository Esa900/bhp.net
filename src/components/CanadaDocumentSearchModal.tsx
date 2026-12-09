import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  X,
  ShieldCheck,
  FileText,
  Copy,
  Check,
  Calendar,
  User,
  ExternalLink,
  AlertTriangle,
  Building,
  MapPin,
  Clock,
  Sparkles,
} from 'lucide-react';
import { CanadaMenuItemConfig, CanadaDocumentRecord } from '../types/canada';
import {
  CANADA_MENU_CONFIGS,
  searchCanadaDocument,
  getStoredCanadaDocuments,
  syncCanadaDocumentsFromServer,
  CANADA_DOCUMENTS_UPDATED_EVENT,
} from '../utils/canadaStorage';
import { findAdminPostByQuery } from '../utils/postsStorage';
import { AdminPost } from '../types';
import {
  FullPdfDocumentViewer,
  UnifiedDocumentData,
  canadaRecordToUnifiedDoc,
  postToUnifiedDoc,
} from './FullPdfDocumentViewer';
import { searchUniversalDocument, searchUniversalDocumentAsync } from '../utils/universalSearch';

interface CanadaDocumentSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeConfig: CanadaMenuItemConfig | null;
  onSelectConfig?: (config: CanadaMenuItemConfig) => void;
  initialQuery?: string;
  preserveSerialOrder?: boolean;
}

export const CanadaDocumentSearchModal: React.FC<CanadaDocumentSearchModalProps> = ({
  isOpen,
  onClose,
  activeConfig,
  onSelectConfig,
  initialQuery = '',
  preserveSerialOrder = false,
}) => {
  const [currentConfig, setCurrentConfig] = useState<CanadaMenuItemConfig>(
    activeConfig || CANADA_MENU_CONFIGS[0]
  );
  const [query, setQuery] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [matchedUniversalDoc, setMatchedUniversalDoc] = useState<UnifiedDocumentData | null>(null);
  const [matchedRecord, setMatchedRecord] = useState<CanadaDocumentRecord | null>(null);
  const [matchedAdminPost, setMatchedAdminPost] = useState<AdminPost | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef<number>(0);
  const lastExecutedQueryRef = useRef<string>('');

  // Sync with activeConfig prop
  useEffect(() => {
    if (activeConfig) {
      setCurrentConfig(activeConfig);
    }
  }, [activeConfig]);

  // When modal opens or config changes, reset query or run explicit initialQuery
  useEffect(() => {
    if (isOpen) {
      syncCanadaDocumentsFromServer().catch(() => {});
      const explicitQuery = (initialQuery || '').trim();
      if (explicitQuery) {
        setQuery(explicitQuery);
        handleSearch(explicitQuery);
      } else {
        searchSeqRef.current++;
        lastExecutedQueryRef.current = '';
        setQuery('');
        setHasSearched(false);
        setIsSearching(false);
        setMatchedUniversalDoc(null);
        setMatchedRecord(null);
        setMatchedAdminPost(null);
        setTimeout(() => inputRef.current?.focus(), 80);
      }
    } else {
      searchSeqRef.current++;
      lastExecutedQueryRef.current = '';
    }
  }, [isOpen, currentConfig, initialQuery]);

  // Listen to storage update events in case admin updates records in another tab
  useEffect(() => {
    const handleUpdate = () => {
      if (hasSearched && query.trim()) {
        const refreshed = searchUniversalDocument(query);
        if (refreshed) {
          setMatchedUniversalDoc(refreshed.document);
          if (refreshed.source === 'canada') setMatchedRecord(refreshed.rawRecord);
        } else {
          const found = searchCanadaDocument(query, currentConfig.id);
          setMatchedRecord(found);
          if (found) setMatchedUniversalDoc(canadaRecordToUnifiedDoc(found));
        }
      }
    };
    window.addEventListener(CANADA_DOCUMENTS_UPDATED_EVENT, handleUpdate);
    window.addEventListener('bhp_posts_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener(CANADA_DOCUMENTS_UPDATED_EVENT, handleUpdate);
      window.removeEventListener('bhp_posts_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [hasSearched, query, currentConfig]);

  // Auto-search as customer types their reference number or ID (debounced 260ms)
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) {
      if (trimmed.length === 0 && hasSearched) {
        searchSeqRef.current++;
        lastExecutedQueryRef.current = '';
        setHasSearched(false);
        setMatchedRecord(null);
        setMatchedAdminPost(null);
        setMatchedUniversalDoc(null);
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

  // Esc key listener
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSearch = async (searchQuery?: string) => {
    const term = (searchQuery !== undefined ? searchQuery : query).trim();
    if (!term) return;

    const seq = ++searchSeqRef.current;
    const isNewTerm = term !== lastExecutedQueryRef.current;
    lastExecutedQueryRef.current = term;

    setIsSearching(true);
    setHasSearched(true);
    setSearchError(null);
    if (isNewTerm) {
      setMatchedUniversalDoc(null);
      setMatchedRecord(null);
      setMatchedAdminPost(null);
    }

    try {
      // 1. Live Firestore query: where("reference_no", "==", term) without login
      const universalResult = await searchUniversalDocumentAsync(
        term,
        preserveSerialOrder ? undefined : (currentConfig.mainTitle || currentConfig.id),
        preserveSerialOrder ? undefined : 'canada'
      );
      if (seq !== searchSeqRef.current) return;
      if (universalResult) {
        setMatchedUniversalDoc(universalResult.document);
        if (universalResult.source === 'canada') {
          setMatchedRecord(universalResult.rawRecord);
        } else if (universalResult.source === 'australia') {
          setMatchedAdminPost(universalResult.rawRecord);
        }
        return;
      }

      // 2. Fallback to in-memory synced records
      const foundCa = searchCanadaDocument(term, currentConfig.id) || searchCanadaDocument(term);
      if (foundCa) {
        setMatchedRecord(foundCa);
        setMatchedUniversalDoc(canadaRecordToUnifiedDoc(foundCa));
        return;
      }
    } catch (err: any) {
      console.warn('Canada search error:', err);
      if (seq === searchSeqRef.current) {
        setSearchError(err?.message || 'Unable to query Firestore database. Please try again.');
      }
    } finally {
      if (seq === searchSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  // If a document has matched, directly show FullPdfDocumentViewer in full screen mode as requested
  if (hasSearched && matchedUniversalDoc) {
    return (
      <FullPdfDocumentViewer
        document={matchedUniversalDoc}
        targetSectionTag={preserveSerialOrder ? undefined : (currentConfig.mainTitle || currentConfig.subMenu)}
        defaultFullScreen={true}
        onSearchAnother={() => {
          searchSeqRef.current++;
          lastExecutedQueryRef.current = '';
          setQuery('');
          setHasSearched(false);
          setMatchedUniversalDoc(null);
          setMatchedRecord(null);
          setMatchedAdminPost(null);
          setTimeout(() => inputRef.current?.focus(), 50);
        }}
        onClose={onClose}
      />
    );
  }

  return (
    <div
      id="canada-search-modal-backdrop"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col items-center pt-10 sm:pt-14 px-3 sm:px-6 overflow-y-auto animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        id="canada-search-modal-container"
        className="w-full max-w-4xl bg-[#17181B] rounded-2xl border border-[#2D3036] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 mb-12 relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* =========================================================================
            MODAL HEADER BAR (Exact 1:1 match to reference screenshot)
           ========================================================================= */}
        <div className="bg-[#1F2228] px-5 py-4 border-b border-[#2C3038] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="p-2 rounded-xl bg-[#F25C05]/15 text-[#F25C05] border border-[#F25C05]/30 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="overflow-hidden">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#FF8E4D] uppercase tracking-wider">
                  {currentConfig.mainTitle.toUpperCase()}
                </span>
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30">
                  Live DVS Search
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-white truncate mt-0.5">
                {currentConfig.fieldLabel} Verification Search
              </h2>
            </div>
          </div>

          <button
            id="canada-search-modal-close"
            type="button"
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-[#2B2F38] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* =========================================================================
            SEARCH BOX FORM (Exact 1:1 match to reference screenshot)
           ========================================================================= */}
        <div className="p-5 sm:p-6 space-y-6">
          <div className="space-y-2">
            <label
              htmlFor="canada-doc-search-input"
              className="block text-xs font-bold uppercase tracking-wider text-gray-300"
            >
              ENTER {currentConfig.fieldLabel.toUpperCase()} / REFERENCE NUMBER / ID:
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
                  id="canada-doc-search-input"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Enter Reference Number or ID..."
                  className="w-full bg-[#121316] border-2 border-[#FF5500] rounded-xl pl-11 pr-10 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#FF5500] transition-all font-mono"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      searchSeqRef.current++;
                      lastExecutedQueryRef.current = '';
                      setQuery('');
                      setHasSearched(false);
                      setMatchedUniversalDoc(null);
                      setMatchedRecord(null);
                      setMatchedAdminPost(null);
                      inputRef.current?.focus();
                    }}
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

            {/* Helper Text without sample */}
            <div className="text-xs text-gray-400 pt-1">
              <span>Enter the official reference ID or TIN printed on your document.</span>
            </div>
          </div>

          {/* =========================================================================
              SEARCH RESULTS DISPLAY
             ========================================================================= */}
          {hasSearched && !isSearching && (
            <div className="pt-2 animate-in fade-in duration-200">
              {searchError ? (
                <div className="p-6 text-center bg-red-950/50 rounded-2xl border border-red-500/40 space-y-2">
                  <AlertTriangle className="w-8 h-8 text-red-400 mx-auto" />
                  <p className="text-xs text-red-200 font-semibold">{searchError}</p>
                </div>
              ) : matchedUniversalDoc ? (
                /* MATCH FOUND - OFFICIAL FULL PDF CERTIFICATE & DOCUMENTS */
                <FullPdfDocumentViewer
                  document={matchedUniversalDoc}
                  targetSectionTag={preserveSerialOrder ? undefined : (currentConfig.mainTitle || currentConfig.subMenu)}
                  onSearchAnother={() => {
                    searchSeqRef.current++;
                    lastExecutedQueryRef.current = '';
                    setQuery('');
                    setHasSearched(false);
                    setSearchError(null);
                    setMatchedUniversalDoc(null);
                    setMatchedRecord(null);
                    setMatchedAdminPost(null);
                    setTimeout(() => inputRef.current?.focus(), 50);
                  }}
                  onClose={onClose}
                />
              ) : (
                /* NO RECORD FOUND */
                <div className="p-8 text-center bg-[#131518] rounded-2xl border border-dashed border-[#2D3038] space-y-3">
                  <AlertTriangle className="w-10 h-10 text-amber-500/80 mx-auto" />
                  <div className="space-y-1">
                    <h4 className="text-base font-bold text-white">
                      No Verified Record Found
                    </h4>
                    <p className="text-xs text-gray-400 max-w-md mx-auto">
                      No official document was found matching "{query}". Please verify that your ID, TIN, or Reference Number is typed correctly.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
