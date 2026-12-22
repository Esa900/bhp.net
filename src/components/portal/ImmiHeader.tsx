import React from 'react';
import { ShieldCheck, FileCheck, Award, Lock, ExternalLink, HelpCircle } from 'lucide-react';

interface ImmiHeaderProps {
  activeTab: 'verification' | 'positive-list' | 'vevo' | 'security';
  onTabChange: (tab: 'verification' | 'positive-list' | 'vevo' | 'security') => void;
  onOpenHelp?: () => void;
}

export const ImmiHeader: React.FC<ImmiHeaderProps> = ({
  activeTab,
  onTabChange,
  onOpenHelp,
}) => {
  return (
    <header className="bg-[#002B49] text-white border-b-4 border-[#C88A24] shadow-md sticky top-0 z-40">
      {/* Top micro-bar: Independent Portal Notice */}
      <div className="bg-[#001D33] text-gray-300 text-[11px] py-1 px-4 sm:px-8 flex flex-wrap items-center justify-between border-b border-[#0A3D63]">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-400"></span>
          <span className="font-medium text-gray-200">Independent Document Verification Portal</span>
          <span className="text-gray-500 hidden sm:inline">|</span>
          <span className="hidden md:inline text-gray-400">Unofficial portal — not affiliated with any government agency</span>
        </div>
        <div className="flex items-center gap-4 text-gray-300">
          <span className="flex items-center gap-1">
            <Lock className="w-3 h-3 text-[#C88A24]" />
            <span className="font-mono text-[10px] text-gray-400">Private Portal</span>
          </span>
          <button
            onClick={onOpenHelp}
            className="hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
          >
            <HelpCircle className="w-3 h-3" />
            <span className="hidden sm:inline">Help & Guidelines</span>
          </button>
        </div>
      </div>

      {/* Main Independent Portal Header Banner */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        {/* Left: Independent Portal Icon & Branding */}
        <div className="flex items-center gap-4">
          <div className="flex items-center justify-center w-14 h-14 bg-gradient-to-br from-[#0F2A44] to-[#0D4F5C] rounded-xl p-1.5 border border-teal-400/40 shadow-inner">
            <FileCheck className="w-8 h-8 text-[#5EEAD4]" />
          </div>

          <div>
            <div className="text-[11px] tracking-wider uppercase text-teal-200 font-semibold flex items-center gap-1.5">
              <span>BHP WORLD</span>
              <span className="text-teal-500">•</span>
              <span className="text-[#FBBF24]">Independent Portal</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight leading-tight flex items-center gap-2">
              <span>BHP WORLD</span>
              <span className="text-xs px-2 py-0.5 rounded-md bg-teal-500/20 text-teal-100 border border-teal-400/40 font-semibold tracking-normal">
                Document Portal
              </span>
            </h1>
            <p className="text-xs text-gray-300">
              Independent Document Lookup &amp; Skilled Work Reference Directory (Not affiliated with BHP Group Ltd)
            </p>
          </div>
        </div>

        {/* Right: Portal Status Badge */}
        <div className="hidden lg:flex items-center gap-3">
          <div className="bg-[#001D33] border border-[#0A3D63] px-3.5 py-2 rounded-lg flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] uppercase font-bold text-gray-400">Service Mode</div>
              <div className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                <span>Independent Record Lookup</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Bar */}
      <nav className="bg-[#00223A] border-t border-[#0A3D63] px-4 sm:px-8 overflow-x-auto scrollbar-none">
        <div className="max-w-7xl mx-auto flex items-center gap-1 sm:gap-2 text-xs sm:text-sm font-semibold">
          <button
            onClick={() => onTabChange('verification')}
            className={`flex items-center gap-2 px-3.5 py-3 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'verification'
                ? 'border-[#C88A24] text-white bg-[#001D33]'
                : 'border-transparent text-gray-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <FileCheck className="w-4 h-4 text-[#FBBF24]" />
            <span>Document Verification & Viewer</span>
          </button>

          <button
            onClick={() => onTabChange('positive-list')}
            className={`flex items-center gap-2 px-3.5 py-3 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'positive-list'
                ? 'border-[#C88A24] text-white bg-[#001D33]'
                : 'border-transparent text-gray-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <Award className="w-4 h-4 text-[#FBBF24]" />
            <span>Positive List for Skilled Work</span>
            <span className="ml-1 text-[10px] px-1.5 py-0.2 rounded-full bg-[#C88A24] text-black font-extrabold">
              ANZSCO
            </span>
          </button>

          <button
            onClick={() => onTabChange('vevo')}
            className={`flex items-center gap-2 px-3.5 py-3 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'vevo'
                ? 'border-[#C88A24] text-white bg-[#001D33]'
                : 'border-transparent text-gray-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>VEVO Entitlements & Work Rights</span>
          </button>

          <button
            onClick={() => onTabChange('security')}
            className={`flex items-center gap-2 px-3.5 py-3 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'security'
                ? 'border-[#C88A24] text-white bg-[#001D33]'
                : 'border-transparent text-gray-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <Lock className="w-4 h-4 text-sky-400" />
            <span>Security & Authenticity Standard</span>
          </button>
        </div>
      </nav>
    </header>
  );
};
