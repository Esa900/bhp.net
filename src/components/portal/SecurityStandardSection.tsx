import React from 'react';
import { ShieldCheck, Lock, CheckCircle, FileCode, Server, Award, AlertCircle } from 'lucide-react';

export const SecurityStandardSection: React.FC = () => {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-[#D5D9DE] overflow-hidden mb-8">
      {/* Header */}
      <div className="bg-[#002B49] text-white p-6 border-b-4 border-[#C88A24]">
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-white/10 text-xs font-semibold text-[#FFCD00] mb-2">
          <Lock className="w-3.5 h-3.5" />
          <span>Independent Document Verification Overview</span>
        </div>
        <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
          Portal Information & Guidelines
        </h2>
        <p className="text-xs sm:text-sm text-gray-300 mt-1 max-w-3xl">
          How documents and reference records are organized and retrieved on this independent portal.
        </p>
      </div>

      <div className="p-6 space-y-6 text-xs sm:text-sm text-gray-700">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Card 1 */}
          <div className="p-4 rounded-xl border border-gray-200 bg-[#F8FAFC]">
            <div className="w-10 h-10 rounded-lg bg-blue-100 text-blue-800 flex items-center justify-center mb-3">
              <Server className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-gray-900 mb-1.5 text-sm">Centralized Record Storage</h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              Uploaded reference documents are indexed under this portal's administrative database so clients can review their files in one place.
            </p>
          </div>

          {/* Card 2 */}
          <div className="p-4 rounded-xl border border-gray-200 bg-[#F8FAFC]">
            <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center mb-3">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-gray-900 mb-1.5 text-sm">Dual Reference Lookup</h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              Records can be searched using your assigned <strong>Reference Number</strong> or <strong>Document ID</strong> provided by the portal administrator.
            </p>
          </div>

          {/* Card 3 */}
          <div className="p-4 rounded-xl border border-gray-200 bg-[#F8FAFC]">
            <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center mb-3">
              <Award className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-gray-900 mb-1.5 text-sm">Independent Portal Disclaimer</h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              This portal is an independent service and is not affiliated with any government department or external corporation.
            </p>
          </div>
        </div>

        {/* Verification Summary Banner */}
        <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
          <div className="text-xs text-blue-950 leading-relaxed">
            <strong>Notice:</strong> For official confirmation of any government-issued visa or permit, always check directly through the issuing government authority's official website.
          </div>
        </div>
      </div>
    </div>
  );
};
