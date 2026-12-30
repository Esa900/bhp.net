import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  X,
  ArrowRight,
  FileText,
  TrendingUp,
  Globe2,
  Briefcase,
  ShieldCheck,
  Tag,
  Paperclip,
} from 'lucide-react';
import { getStoredAdminPosts, syncAdminPostsFromServer } from '../utils/postsStorage';
import { getStoredCanadaDocuments, syncCanadaDocumentsFromServer } from '../utils/canadaStorage';
import { searchUniversalDocumentAsync, UniversalSearchResult } from '../utils/universalSearch';
import { AdminPost } from '../types';
import { CanadaDocumentRecord } from '../types/canada';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenDocumentSearch?: (menuItemId?: string, queryText?: string) => void;
  onOpenCanadaSearch?: (queryText?: string) => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onOpenDocumentSearch,
  onOpenCanadaSearch,
}) => {
  const [query, setQuery] = useState('');
  const [adminPosts, setAdminPosts] = useState<AdminPost[]>([]);
  const [canadaDocs, setCanadaDocs] = useState<CanadaDocumentRecord[]>([]);
  const [serverResult, setServerResult] = useState<UniversalSearchResult | null>(null);
  const [isSearchingLive, setIsSearchingLive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef<number>(0);

  useEffect(() => {
    if (isOpen) {
      setAdminPosts(getStoredAdminPosts());
      setCanadaDocs(getStoredCanadaDocuments());
      setServerResult(null);
      syncAdminPostsFromServer().then((posts) => setAdminPosts(posts)).catch(() => {});
      syncCanadaDocumentsFromServer().then((docs) => setCanadaDocs(docs)).catch(() => {});
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      searchSeqRef.current++;
      setQuery('');
      setServerResult(null);
    }
  }, [isOpen]);

  // Live debounced server search for mobile and desktop
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) {
      searchSeqRef.current++;
      setServerResult(null);
      setIsSearchingLive(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = setTimeout(async () => {
      setIsSearchingLive(true);
      try {
        const res = await searchUniversalDocumentAsync(trimmed);
        if (seq !== searchSeqRef.current) return;
        setServerResult(res);
      } catch (err) {
        console.warn('Live search error:', err);
      } finally {
        if (seq === searchSeqRef.current) {
          setIsSearchingLive(false);
        }
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [query, isOpen]);

  if (!isOpen) return null;

  const quickLinks = [
    { title: 'Copper production & decarbonisation', icon: TrendingUp, section: 'Commodities' },
    { title: 'Global network & resource updates', icon: TrendingUp, section: 'Updates' },
    { title: 'Annual Report & Climate Transition Action Plan', icon: FileText, section: 'Reports' },
    { title: 'Global Careers & Graduate Programs', icon: Briefcase, section: 'Careers' },
    { title: 'Western Australia Iron Ore (WAIO) operations', icon: Globe2, section: 'Operations' },
  ];

  const trimmed = query.trim().toLowerCase();

  const filteredLinks = trimmed
    ? quickLinks.filter(
        (l) =>
          l.title.toLowerCase().includes(trimmed) || l.section.toLowerCase().includes(trimmed)
      )
    : quickLinks;

  // Filter matched admin posts (Australia)
  const cleanTrimmed = trimmed.replace(/[-\s_./#:]/g, '');
  const digitsTrimmed = cleanTrimmed.replace(/\D/g, '');

  const matchedPosts = trimmed
    ? adminPosts.filter((p) => {
        if (p.status === 'Archived' || p.status === 'Draft') return false;
        const cleanRef = (p.refNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cleanUniq = (p.uniqueNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cleanCand = (p.candidateName || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cleanId = (p.id || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cleanVrf = (p.verificationIdNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');

        if (
          cleanRef.includes(cleanTrimmed) ||
          cleanTrimmed.includes(cleanRef) ||
          (cleanUniq && (cleanUniq.includes(cleanTrimmed) || cleanTrimmed.includes(cleanUniq))) ||
          cleanCand.includes(cleanTrimmed) ||
          cleanId.includes(cleanTrimmed) ||
          cleanVrf.includes(cleanTrimmed) ||
          p.title.toLowerCase().includes(trimmed) ||
          p.category.toLowerCase().includes(trimmed)
        ) {
          return true;
        }

        if (digitsTrimmed && digitsTrimmed.length >= 3) {
          const refDigits = cleanRef.replace(/\D/g, '');
          const uniqDigits = cleanUniq.replace(/\D/g, '');
          const vrfDigits = cleanVrf.replace(/\D/g, '');
          if (
            (refDigits && (refDigits === digitsTrimmed || refDigits.includes(digitsTrimmed) || digitsTrimmed.includes(refDigits))) ||
            (uniqDigits && (uniqDigits === digitsTrimmed || uniqDigits.includes(digitsTrimmed) || digitsTrimmed.includes(uniqDigits))) ||
            (vrfDigits && (vrfDigits === digitsTrimmed || vrfDigits.includes(digitsTrimmed) || digitsTrimmed.includes(vrfDigits)))
          ) {
            return true;
          }
        }

        return false;
      })
    : [];

  // Filter matched Canada documents
  const matchedCanada = trimmed
    ? canadaDocs.filter((c) => {
        if (c.status === 'Archived') return false;
        const matchField = (val?: string) => {
          if (!val) return false;
          const cleanVal = val.toLowerCase().replace(/[-\s_./#:]/g, '');
          if (cleanVal.includes(cleanTrimmed) || cleanTrimmed.includes(cleanVal)) {
            return true;
          }
          if (digitsTrimmed && digitsTrimmed.length >= 3) {
            const valDigits = cleanVal.replace(/\D/g, '');
            if (valDigits && (valDigits === digitsTrimmed || valDigits.includes(digitsTrimmed) || digitsTrimmed.includes(valDigits))) {
              return true;
            }
          }
          return false;
        };
        return (
          matchField(c.uniqueNumber) ||
          matchField(c.tinOrRef) ||
          matchField(c.idNumber) ||
          matchField(c.verificationIdNo) ||
          matchField(c.transitionIdNo) ||
          matchField(c.referenceNo) ||
          matchField(c.id) ||
          (Boolean(c.candidateName) && c.candidateName.toLowerCase().includes(trimmed)) ||
          (Boolean(c.mainTitle) && c.mainTitle.toLowerCase().includes(trimmed))
        );
      })
    : [];

  const cleanServerRef = (serverResult?.document?.referenceNumber || '')
    .toLowerCase()
    .replace(/[-\s_./#:]/g, '');
  const serverRawId = serverResult?.rawRecord?.id;

  const dedupMatchedPosts = matchedPosts.filter((p) => {
    if (!serverResult) return true;
    if (serverRawId && p.id === serverRawId) return false;
    const pCleanRef = (p.refNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
    if (cleanServerRef && pCleanRef && pCleanRef === cleanServerRef) return false;
    return true;
  });

  const dedupMatchedCanada = matchedCanada.filter((c) => {
    if (!serverResult) return true;
    if (serverRawId && c.id === serverRawId) return false;
    const caRefs = [c.tinOrRef, c.referenceNo, c.idNumber, c.verificationIdNo]
      .filter(Boolean)
      .map((r) => String(r).toLowerCase().replace(/[-\s_./#:]/g, ''));
    if (cleanServerRef && caRefs.includes(cleanServerRef)) return false;
    return true;
  });

  const handleSelectAdminPost = (post: AdminPost) => {
    onClose();
    if (onOpenDocumentSearch) {
      onOpenDocumentSearch('australia-work-permit', post.refNumber);
    }
  };

  const handleSelectCanadaDoc = (doc: CanadaDocumentRecord) => {
    onClose();
    const q = doc.tinOrRef || doc.referenceNo || doc.idNumber || doc.id;
    if (onOpenCanadaSearch) {
      onOpenCanadaSearch(q);
    } else if (onOpenDocumentSearch) {
      onOpenDocumentSearch('australia-work-permit', q);
    }
  };

  const handleSelectServerResult = (res: UniversalSearchResult) => {
    onClose();
    if (res.source === 'canada' && onOpenCanadaSearch) {
      onOpenCanadaSearch(res.document.referenceNumber);
    } else if (onOpenDocumentSearch) {
      onOpenDocumentSearch('australia-work-permit', res.document.referenceNumber);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    onClose();
    const target = serverResult?.document?.referenceNumber || q;
    if (serverResult?.source === 'canada' && onOpenCanadaSearch) {
      onOpenCanadaSearch(target);
    } else if (onOpenDocumentSearch) {
      onOpenDocumentSearch('australia-work-permit', target);
    }
  };

  return (
    <div
      id="search-modal-backdrop"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex flex-col items-center pt-16 sm:pt-24 px-4"
    >
      <div className="w-full max-w-3xl bg-[#1D1F22] rounded-xl border border-[#34373C] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Search Input Bar */}
        <form onSubmit={handleSubmit} className="flex items-center px-6 py-5 border-b border-[#2C2E33] gap-3">
          <Search className="w-6 h-6 text-[#F25C05] shrink-0" />
          <input
            ref={inputRef}
            id="search-main-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search reports, Reference / ID number, candidate name..."
            className="w-full bg-transparent text-white placeholder-gray-400 text-lg sm:text-xl font-normal focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setServerResult(null);
              }}
              className="text-gray-400 hover:text-white p-1 cursor-pointer"
              aria-label="Clear query"
            >
              <X className="w-5 h-5" />
            </button>
          )}
          <button
            type="submit"
            disabled={!query.trim()}
            className="px-3.5 py-1.5 bg-[#FF5500] hover:bg-[#E64200] disabled:opacity-40 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors shrink-0"
          >
            Search
          </button>
          <button
            id="search-modal-close-btn"
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-white px-2 py-1 rounded bg-[#2A2D33] text-xs font-semibold uppercase tracking-wider cursor-pointer"
          >
            ESC
          </button>
        </form>

        {/* Results / Quick Topics */}
        <div className="p-6 max-h-[60vh] overflow-y-auto space-y-5">
          {/* Matched Verified Documents (Live Server Match or Local Canada / Australia) */}
          {(serverResult || dedupMatchedPosts.length > 0 || dedupMatchedCanada.length > 0) && (
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    Verified Official Documents ({(serverResult ? 1 : 0) + dedupMatchedPosts.length + dedupMatchedCanada.length})
                  </span>
                </div>
                {isSearchingLive && (
                  <span className="text-[10px] text-orange-400 animate-pulse font-mono font-bold">
                    Searching central database...
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {/* 1. Prioritize Server Live Result (Guaranteed Cross-Device Match) */}
                {serverResult && (
                  <button
                    type="button"
                    onClick={() => handleSelectServerResult(serverResult)}
                    className="w-full flex items-center justify-between p-3.5 rounded-xl bg-gradient-to-r from-[#18261F] to-[#201D1A] border-2 border-emerald-500/60 hover:border-emerald-400 transition-all text-left group cursor-pointer shadow-lg"
                  >
                    <div className="flex items-center gap-3 overflow-hidden pr-3">
                      <div className="p-2.5 rounded-xl bg-emerald-500/25 text-emerald-300 shrink-0 border border-emerald-500/40">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="overflow-hidden">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-mono font-black text-[#FF8E4D]">
                            {serverResult.document.referenceNumber}
                          </span>
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            {serverResult.source === 'canada' ? 'Canada CA' : 'Australia AU'}
                          </span>
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#25282F] text-gray-300 font-semibold">
                            {serverResult.document.category}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-white group-hover:text-emerald-300 transition-colors truncate mt-1">
                          {serverResult.document.candidateName ? `${serverResult.document.candidateName} — ${serverResult.document.title}` : serverResult.document.title}
                        </div>
                        <div className="text-xs text-gray-400 flex items-center gap-2 mt-0.5 flex-wrap">
                          <span>{serverResult.document.issueDate}</span>
                          {serverResult.document.passportNumber && (
                            <>
                              <span>•</span>
                              <span className="font-mono text-gray-200 font-bold">Passport: {serverResult.document.passportNumber}</span>
                            </>
                          )}
                          {serverResult.document.attachedDocuments && serverResult.document.attachedDocuments.length > 0 && (
                            <>
                              <span>•</span>
                              <span className="flex items-center gap-1 text-[#FF8E4D] font-bold">
                                <Paperclip className="w-3 h-3" />
                                {serverResult.document.attachedDocuments.length} PDF / Dossier Attached
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-emerald-400 group-hover:translate-x-1.5 transition-all shrink-0" />
                  </button>
                )}
                {/* Australia Posts */}
                {dedupMatchedPosts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => handleSelectAdminPost(post)}
                    className="w-full flex items-center justify-between p-3.5 rounded-lg bg-[#182320] border border-emerald-500/30 hover:bg-[#1E2D29] hover:border-emerald-500/50 transition-colors text-left group cursor-pointer"
                  >
                    <div className="flex items-center gap-3 overflow-hidden pr-3">
                      <div className="p-2 rounded bg-emerald-500/20 text-emerald-400 shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="overflow-hidden">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-[#FF8E4D]">
                            {post.refNumber}
                          </span>
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold border border-blue-500/30">
                            Australia AU
                          </span>
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#25282F] text-gray-300 font-semibold">
                            {post.category}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors truncate mt-0.5">
                          {post.candidateName ? `${post.candidateName} — ${post.title}` : post.title}
                        </div>
                        <div className="text-xs text-gray-400 flex items-center gap-2 mt-0.5">
                          <span>{post.date}</span>
                          {post.passportNumber && (
                            <>
                              <span>•</span>
                              <span className="font-mono text-gray-300">Passport: {post.passportNumber}</span>
                            </>
                          )}
                          {post.attachedDocuments && post.attachedDocuments.length > 0 && (
                            <>
                              <span>•</span>
                              <span className="flex items-center gap-1 text-red-400">
                                <Paperclip className="w-3 h-3" />
                                {post.attachedDocuments.length} PDF/Document(s)
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-emerald-400 group-hover:translate-x-1 transition-all shrink-0" />
                  </button>
                ))}

                {/* Canada Documents */}
                {dedupMatchedCanada.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => handleSelectCanadaDoc(doc)}
                    className="w-full flex items-center justify-between p-3.5 rounded-lg bg-[#241a18] border border-amber-500/30 hover:bg-[#2c201d] hover:border-amber-500/50 transition-colors text-left group cursor-pointer"
                  >
                    <div className="flex items-center gap-3 overflow-hidden pr-3">
                      <div className="p-2 rounded bg-amber-500/20 text-amber-400 shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="overflow-hidden">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-[#FF8E4D]">
                            {doc.tinOrRef || doc.referenceNo || doc.idNumber}
                          </span>
                          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 font-bold border border-red-500/30">
                            Canada CA
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-white group-hover:text-amber-300 transition-colors truncate mt-0.5">
                          {doc.candidateName} — {doc.mainTitle}
                        </div>
                        <div className="text-xs text-gray-400 flex items-center gap-2 mt-0.5">
                          <span>{doc.issueDate}</span>
                          {doc.passportNumber && (
                            <>
                              <span>•</span>
                              <span className="font-mono text-gray-300">Passport: {doc.passportNumber}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-amber-400 group-hover:translate-x-1 transition-all shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2.5">
              {query ? 'Website Topics' : 'Popular Searches'}
            </div>

            <div className="space-y-2">
              {filteredLinks.length > 0 ? (
                filteredLinks.map((item, idx) => {
                  const IconComponent = item.icon;
                  return (
                    <button
                      key={idx}
                      onClick={onClose}
                      className="w-full flex items-center justify-between p-3.5 rounded-lg bg-[#25282E] hover:bg-[#2F323A] transition-colors text-left group cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded bg-[#1D1F22] text-[#F25C05]">
                          <IconComponent className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-sm font-medium text-white group-hover:text-[#F25C05] transition-colors">
                            {item.title}
                          </div>
                          <div className="text-xs text-gray-400">{item.section}</div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-gray-500 group-hover:text-[#F25C05] group-hover:translate-x-1 transition-all" />
                    </button>
                  );
                })
              ) : !serverResult && dedupMatchedPosts.length === 0 && dedupMatchedCanada.length === 0 ? (
                <div className="py-8 text-center text-gray-400 text-sm">
                  No matching results found for "{query}". Try searching by Reference number (e.g. <span className="text-[#F25C05]">GN-DOC-2026</span>) or keyword.
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-[#17181A] border-t border-[#26282B] text-xs text-gray-400 flex items-center justify-between">
          <span>Search across BHP WORLD records & documents</span>
          <span className="text-[#F25C05] font-medium">BHP WORLD</span>
        </div>
      </div>

      <div className="flex-1 w-full" onClick={onClose} />
    </div>
  );
};
