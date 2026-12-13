import React, { useRef, useState } from 'react';
import {
  Plus,
  Upload,
  Trash2,
  Eye,
  RotateCcw,
  FileText,
  Star,
  AlertTriangle,
  X,
  Shield,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { AttachedDoc } from '../../types';
import {
  PDF_SLOT_NUMBERS,
  isSameAttachmentSection,
  normalizeSlotNumber,
  sortAttachedDocsBySlot,
} from '../../utils/attachedDocSorting';
import { triggerBrowserFileAction } from '../../utils/fileUpload';

export interface SectionOption {
  value: string;
  label: string;
}

interface PdfSlotManagerProps {
  attachedDocuments: AttachedDoc[];
  defaultSectionTag: string;
  sectionOptions: SectionOption[];
  themeColor: 'red' | 'blue';
  isUploadingFiles: boolean;
  uploadError: string | null;
  onClearUploadError: () => void;
  shouldOfferVerify: boolean;
  isVerifyingInline: boolean;
  onInlineVerify: () => void;
  onUploadToSlot: (slotNumber: number, files: File[]) => Promise<void>;
  onUpdateDocuments: (nextDocs: AttachedDoc[]) => void;
  onRemoveDoc: (docId: string) => void;
}

export const PdfSlotManager: React.FC<PdfSlotManagerProps> = ({
  attachedDocuments,
  defaultSectionTag,
  sectionOptions,
  themeColor,
  isUploadingFiles,
  uploadError,
  onClearUploadError,
  shouldOfferVerify,
  isVerifyingInline,
  onInlineVerify,
  onUploadToSlot,
  onUpdateDocuments,
  onRemoveDoc,
}) => {
  const [showSlotGrid, setShowSlotGrid] = useState<boolean>(false);
  const [activeUploadSlot, setActiveUploadSlot] = useState<number>(1);
  const slotFileInputRef = useRef<HTMLInputElement | null>(null);

  const isRed = themeColor === 'red';
  const sortedDocs = sortAttachedDocsBySlot(attachedDocuments);

  // Map each doc to an explicit slot 1..10 without collisions
  const slotMap = new Map<number, AttachedDoc>();
  const unslottedDocs: AttachedDoc[] = [];

  for (const doc of sortedDocs) {
    const explicit = normalizeSlotNumber(doc.slotNumber);
    if (explicit !== undefined && !slotMap.has(explicit)) {
      slotMap.set(explicit, { ...doc, slotNumber: explicit });
    } else {
      unslottedDocs.push(doc);
    }
  }
  for (const doc of unslottedDocs) {
    const freeSlot = PDF_SLOT_NUMBERS.find((n) => !slotMap.has(n));
    if (freeSlot !== undefined) {
      slotMap.set(freeSlot, { ...doc, slotNumber: freeSlot });
    }
  }

  const handleOpenPickerForSlot = (slotNum: number) => {
    setActiveUploadSlot(slotNum);
    if (slotFileInputRef.current) {
      slotFileInputRef.current.value = '';
      slotFileInputRef.current.click();
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const files = inputEl.files ? (Array.from(inputEl.files) as File[]) : [];
    if (files.length === 0) return;
    setShowSlotGrid(true);
    try {
      await onUploadToSlot(activeUploadSlot, files);
    } finally {
      if (inputEl) inputEl.value = '';
    }
  };

  const handleSectionChange = (docId: string, newSection: string) => {
    const next = Array.from(slotMap.values()).map((d) =>
      d.id === docId ? { ...d, sectionTag: newSection } : d
    );
    onUpdateDocuments(sortAttachedDocsBySlot(next));
  };

  const handleTogglePrimary = (docId: string) => {
    const targetDoc = Array.from(slotMap.values()).find((d) => d.id === docId);
    if (!targetDoc) return;
    const nextPrimary = !targetDoc.isPrimary;
    const targetSection = targetDoc.sectionTag || defaultSectionTag;

    const next = Array.from(slotMap.values()).map((d) => {
      if (d.id === docId) {
        return { ...d, isPrimary: nextPrimary };
      }
      if (
        nextPrimary &&
        isSameAttachmentSection(d.sectionTag || defaultSectionTag, targetSection)
      ) {
        return { ...d, isPrimary: false };
      }
      return d;
    });
    onUpdateDocuments(sortAttachedDocsBySlot(next));
  };

  const handleMoveSlot = (docId: string, targetSlot: number) => {
    const allDocs = Array.from(slotMap.values());
    const sourceDoc = allDocs.find((d) => d.id === docId);
    if (!sourceDoc) return;
    const oldSlot = sourceDoc.slotNumber;
    if (oldSlot === targetSlot) return;

    const displaced = slotMap.get(targetSlot);
    const next = allDocs.map((d) => {
      if (d.id === docId) return { ...d, slotNumber: targetSlot };
      if (displaced && d.id === displaced.id && oldSlot !== undefined) {
        return { ...d, slotNumber: oldSlot };
      }
      return d;
    });
    onUpdateDocuments(sortAttachedDocsBySlot(next));
  };

  const occupiedCount = slotMap.size;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="text-xs font-bold text-white flex items-center gap-1.5">
          <FileText className={`w-4 h-4 ${isRed ? 'text-red-400' : 'text-blue-400'}`} />
          <span>Attached PDF Documents & Scans (পিডিএফ ফাইলসমূহ)</span>
        </label>
        <span
          className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
            isRed
              ? 'bg-red-500/15 text-red-300 border-red-500/30'
              : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
          }`}
        >
          {occupiedCount} / 10 Slots Used (1–10 Serial)
        </span>
      </div>

      <div className="p-3 bg-[#141517] rounded-xl border border-[#2D313A] space-y-3">
        <input
          type="file"
          ref={slotFileInputRef}
          multiple
          accept=".pdf, application/pdf, image/*"
          onChange={handleFileInputChange}
          className="hidden"
        />

        {/* Primary Toggle Button: Click to reveal/toggle Slots 1 to 10 */}
        <button
          type="button"
          onClick={() => setShowSlotGrid((prev) => !prev)}
          className={`w-full py-3 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer ${
            isRed
              ? 'bg-gradient-to-r from-red-600 to-[#FF5500] hover:from-red-500 hover:to-[#FF6B1A] text-white shadow-red-600/20'
              : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-blue-600/20'
          }`}
        >
          <Plus className="w-4 h-4" />
          <span>Add New PDF (নতুন পিডিএফ যোগ করুন — Slot 1 to 10)</span>
          {showSlotGrid ? (
            <ChevronUp className="w-4 h-4 ml-1" />
          ) : (
            <ChevronDown className="w-4 h-4 ml-1" />
          )}
        </button>

        {isUploadingFiles && (
          <div className="p-2.5 rounded-lg bg-blue-950/40 border border-blue-800/50 text-blue-200 text-xs flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
            <span>Uploading file to Slot {String(activeUploadSlot).padStart(2, '0')}...</span>
          </div>
        )}

        {uploadError && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-red-200 text-xs space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span className="break-words">{uploadError}</span>
              </div>
              <button
                type="button"
                onClick={onClearUploadError}
                className="text-red-400 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {shouldOfferVerify && (
              <button
                type="button"
                onClick={onInlineVerify}
                disabled={isVerifyingInline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>{isVerifyingInline ? 'Verifying...' : 'Verify Admin Email'}</span>
              </button>
            )}
          </div>
        )}

        <p className="text-[11px] text-gray-400 leading-normal">
          💡 <strong>Slot ১ থেকে ১০ সিরিয়াল সিস্টেম:</strong> আপনি যে নম্বরের Slot-এ পিডিএফ আপলোড করবেন, কাস্টমারের কাছে ঠিক সেই সিরিয়ালে শো করবে (BHP অফিসিয়াল ডকুমেন্টের পর)। আর কোনো সেকশনে <strong>Primary</strong> সেট করলে সেই সেকশনে সার্চ দিলে সেটি BHP অফিসিয়ালের ঠিক পরেই দেখাবে।
        </p>

        {/* Slot 1..10 Interactive Picker List */}
        {(showSlotGrid || occupiedCount > 0) && (
          <div className="space-y-2 pt-2 border-t border-[#23262E]">
            {PDF_SLOT_NUMBERS.filter((slotNum) => showSlotGrid || slotMap.has(slotNum)).map(
              (slotNum) => {
                const doc = slotMap.get(slotNum);
                const slotLabel = `SLOT ${String(slotNum).padStart(2, '0')}`;

                if (!doc) {
                  return (
                    <div
                      key={`slot-${slotNum}`}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#101216] border border-dashed border-[#2B303C] hover:border-[#42495B] transition-colors"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-black border ${
                            isRed
                              ? 'bg-red-500/10 text-red-300 border-red-500/30'
                              : 'bg-blue-500/10 text-blue-300 border-blue-500/30'
                          }`}
                        >
                          {slotLabel}
                        </span>
                        <span className="text-xs text-gray-400 font-medium">
                          খালি স্লট — {slotNum} নং সিরিয়ালে PDF আপলোড করুন
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={isUploadingFiles}
                        onClick={() => handleOpenPickerForSlot(slotNum)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                          isRed
                            ? 'bg-red-600/90 hover:bg-red-500 text-white'
                            : 'bg-blue-600/90 hover:bg-blue-500 text-white'
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload to {slotLabel}</span>
                      </button>
                    </div>
                  );
                }

                const currentSection = doc.sectionTag || defaultSectionTag;
                const hasSectionInOptions = sectionOptions.some((o) => o.value === currentSection);

                return (
                  <div
                    key={doc.id || `slot-${slotNum}`}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#191C22] border transition-colors ${
                      doc.isPrimary
                        ? 'border-emerald-500/50 bg-emerald-950/15'
                        : isRed
                        ? 'border-[#2B303C] hover:border-red-500/40'
                        : 'border-[#2B303C] hover:border-blue-500/40'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-black shrink-0 ${
                          isRed ? 'bg-red-600 text-white' : 'bg-blue-600 text-white'
                        }`}
                      >
                        {slotLabel}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-white truncate max-w-[220px] sm:max-w-xs">
                            {doc.name}
                          </span>
                          <span className="text-[10px] text-gray-400 font-mono shrink-0">
                            ({doc.size})
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Section selector */}
                          <select
                            value={currentSection}
                            onChange={(e) => handleSectionChange(doc.id, e.target.value)}
                            className="bg-[#121317] border border-[#2D313A] rounded-md px-2 py-1 text-[10px] text-amber-300 focus:outline-none max-w-[200px]"
                            title="এই পিডিএফ কোন সেকশনে শো করবে"
                          >
                            {!hasSectionInOptions && currentSection && (
                              <option value={currentSection}>{currentSection}</option>
                            )}
                            {sectionOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          {/* Per-section Primary toggle */}
                          <button
                            type="button"
                            onClick={() => handleTogglePrimary(doc.id)}
                            className={`px-2 py-1 text-[10px] font-bold rounded-md cursor-pointer transition-colors flex items-center gap-1 ${
                              doc.isPrimary
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                                : 'text-gray-300 hover:text-white bg-[#222630] border border-[#2F3543]'
                            }`}
                            title="এই সেকশনে সার্চ দিলে BHP অফিসিয়ালের ঠিক পরেই এটি দেখাবে"
                          >
                            <Star
                              className={`w-3 h-3 ${
                                doc.isPrimary ? 'fill-emerald-400 text-emerald-400' : 'text-gray-400'
                              }`}
                            />
                            <span>
                              {doc.isPrimary ? 'Primary (This Section)' : 'Set Primary'}
                            </span>
                          </button>

                          {/* Move/Swap Slot selector */}
                          <select
                            value={slotNum}
                            onChange={(e) => handleMoveSlot(doc.id, Number(e.target.value))}
                            className="bg-[#121317] border border-[#2D313A] rounded-md px-1.5 py-1 text-[10px] font-mono text-gray-300 focus:outline-none cursor-pointer"
                            title="Change Slot Serial (1-10)"
                          >
                            {PDF_SLOT_NUMBERS.map((n) => (
                              <option key={n} value={n}>
                                Slot {String(n).padStart(2, '0')}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        disabled={isUploadingFiles}
                        onClick={() => handleOpenPickerForSlot(slotNum)}
                        className="px-2 py-1.5 rounded-md text-[10px] font-bold bg-[#232733] hover:bg-[#2F3546] text-gray-200 cursor-pointer flex items-center gap-1"
                        title={`Replace file in ${slotLabel}`}
                      >
                        <Upload className="w-3 h-3" />
                        <span>Replace</span>
                      </button>
                      {doc.dataUrl && doc.dataUrl !== '#' && (
                        <button
                          type="button"
                          onClick={() => triggerBrowserFileAction(doc.dataUrl, doc.name, 'view')}
                          className="p-1.5 rounded-md text-gray-400 hover:text-white hover:bg-[#252A36] transition-colors cursor-pointer"
                          title="Admin Preview"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#38bdf8]" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveDoc(doc.id)}
                        className="p-1.5 rounded-md text-gray-400 hover:text-red-400 hover:bg-red-950/40 transition-colors cursor-pointer"
                        title={`Remove ${slotLabel}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }
            )}
          </div>
        )}
      </div>
    </div>
  );
};
