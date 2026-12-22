import React from 'react';
import { Lock, ShieldCheck, ExternalLink, Globe } from 'lucide-react';

export const ImmiFooter: React.FC = () => {
  return (
    <footer className="bg-[#001D33] text-gray-300 border-t-4 border-[#C88A24] text-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8 pb-8 border-b border-[#0A3D63]">
          {/* Col 1 */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="text-[#5EEAD4]">BHP WORLD</span>
              <span className="text-amber-300 text-xs font-semibold">• Document Portal</span>
            </div>
            <p className="text-gray-400 text-xs leading-relaxed">
              Independent online document lookup and visa tracking utility. Not affiliated with BHP Group Limited or any government agency.
            </p>
            <div className="flex items-center gap-2 text-[11px] text-gray-400 font-mono">
              <Lock className="w-3.5 h-3.5 text-[#C88A24]" />
              <span>Independent Service Portal</span>
            </div>
          </div>

          {/* Col 2 */}
          <div>
            <h4 className="font-bold text-white uppercase text-xs tracking-wider mb-3">
              Portal Sections
            </h4>
            <ul className="space-y-2 text-gray-400">
              <li><a href="#verification-search" className="hover:text-white transition-colors">Document Lookup</a></li>
              <li><a href="#positive-list-section" className="hover:text-white transition-colors">Skilled Work Reference List</a></li>
              <li><a href="#vevo-section" className="hover:text-white transition-colors">Entitlements Reference</a></li>
              <li><a href="#" className="hover:text-white transition-colors">Application Overview</a></li>
            </ul>
          </div>

          {/* Col 3 */}
          <div>
            <h4 className="font-bold text-white uppercase text-xs tracking-wider mb-3">
              Reference Categories
            </h4>
            <ul className="space-y-2 text-gray-400">
              <li><span>Engineering & Technical</span></li>
              <li><span>Trades & Construction</span></li>
              <li><span>IT & Network Services</span></li>
              <li><span>Vocational Assessments</span></li>
            </ul>
          </div>

          {/* Col 4 */}
          <div>
            <h4 className="font-bold text-white uppercase text-xs tracking-wider mb-3">
              Independent Notice
            </h4>
            <p className="text-gray-400 text-xs leading-relaxed mb-3">
              Records displayed here are managed solely by the portal operator for client reference. Always verify official visa statuses directly with the relevant government authority.
            </p>
            <div className="p-2.5 rounded bg-[#002B49] border border-[#0A3D63] text-[11px] text-emerald-400 font-mono flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Independent Portal Active</span>
            </div>
          </div>
        </div>

        {/* Bottom copyright & legal */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-gray-500 text-[11px]">
          <div>
            © 2026 BHP WORLD. Independent &amp; unofficial platform.
          </div>
          <div className="flex items-center gap-4">
            <span className="hover:text-gray-300">Privacy Policy</span>
            <span>•</span>
            <span className="hover:text-gray-300">Accessibility</span>
            <span>•</span>
            <span className="hover:text-gray-300">Terms of Use</span>
            <span>•</span>
            <span className="hover:text-gray-300">Disclaimer</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
