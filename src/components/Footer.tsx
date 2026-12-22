import React from 'react';
import { ArrowUp } from 'lucide-react';
import { BhpLogo } from './common/BhpLogo';

interface FooterProps {
  onOpenPrivacy?: () => void;
  onOpenModernSlavery?: () => void;
  onOpenTerms?: () => void;
  onOpenCookies?: () => void;
  onOpenAbout?: () => void;
  onOpenInvestors?: () => void;
  onOpenCareers?: () => void;
  onOpenSuppliers?: () => void;
  onOpenContact?: () => void;
  onOpenPortal?: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onOpenPrivacy,
  onOpenModernSlavery,
  onOpenTerms,
  onOpenCookies,
  onOpenAbout,
  onOpenInvestors,
  onOpenCareers,
  onOpenSuppliers,
  onOpenContact,
  onOpenPortal,
}) => {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer id="bhp-footer" className="relative bg-[#0A0D12] text-white pt-14 pb-16 border-t border-[#1C202B]">
      {/* Scroll to top floating button */}
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 relative -top-20">
        <button
          id="scroll-to-top-button"
          type="button"
          onClick={scrollToTop}
          className="w-12 h-12 rounded-full bg-[#131722] text-[#FF5500] hover:bg-[#FF5500] hover:text-white shadow-2xl border border-[#242C3D] flex items-center justify-center transition-all hover:-translate-y-1 focus:outline-none cursor-pointer group"
          aria-label="Scroll back to top of page"
        >
          <ArrowUp className="w-6 h-6 stroke-[2.5] transition-transform group-hover:-translate-y-0.5" />
        </button>
      </div>

      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 -mt-6">
        {/* Top Section: Logo & Main Navigation Columns */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12">
          
          {/* Logo & Copyright */}
          <div className="md:col-span-4">
            <button
              type="button"
              onClick={scrollToTop}
              className="block text-left cursor-pointer focus:outline-none"
              aria-label="BHP WORLD Home"
            >
              <BhpLogo size="lg" showTagline={true} />
            </button>
            <span className="text-xs text-gray-400 mt-3 block font-medium">
              © 2026 BHP WORLD. Independent Service.
            </span>
            <p className="text-[11px] text-gray-500 mt-1.5 leading-relaxed max-w-xs">
              Independent visa &amp; network services portal. Not affiliated with BHP Group Limited or any government agency.
            </p>
          </div>

          {/* Navigation Columns */}
          <div className="md:col-span-8 grid grid-cols-2 sm:grid-cols-2 gap-8 lg:gap-16 sm:justify-end">
            {/* Column 1 */}
            <ul className="space-y-3.5">
              <li>
                <button
                  type="button"
                  onClick={onOpenAbout}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  About
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenInvestors}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  Investors
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenCareers}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  Careers
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenSuppliers}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  Suppliers
                </button>
              </li>
            </ul>

            {/* Column 2 */}
            <ul className="space-y-3.5">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('what-we-produce');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  What we do
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('bento-grid-section');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  Sustainability
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('latest-news-section');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  News
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenContact}
                  className="text-base sm:text-lg font-bold text-white hover:text-[#FF5500] transition-colors cursor-pointer text-left"
                >
                  Contact us
                </button>
              </li>
            </ul>
          </div>

        </div>

        {/* Divider */}
        <div className="border-t border-[#1C202B] pt-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 text-xs text-gray-400">
            
            {/* Independent Service Notice */}
            <div className="flex items-center gap-2 text-gray-400">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
              <span className="font-medium text-gray-300">BHP WORLD — Independent Visa &amp; Network Services</span>
            </div>

            {/* Legal Links */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={onOpenModernSlavery}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Modern Slavery Act Statement
              </button>
              <button
                type="button"
                onClick={onOpenTerms}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Terms of use
              </button>
              <button
                type="button"
                onClick={onOpenCookies}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Cookie Preferences
              </button>
              {onOpenPortal && (
                <button
                  type="button"
                  onClick={onOpenPortal}
                  className="text-[#FFCD00] hover:underline transition-colors cursor-pointer font-bold flex items-center gap-1"
                >
                  <span>Document Verification Portal</span>
                </button>
              )}
            </div>

          </div>
        </div>

      </div>
    </footer>
  );
};
