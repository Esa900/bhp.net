import React from 'react';
import { X, Shield, FileCheck, Scale, Award, HeartHandshake } from 'lucide-react';

export type LegalDocType = 'privacy' | 'modern-slavery' | 'terms' | 'code-of-conduct' | 'bhp-foundation';

interface LegalModalProps {
  type: LegalDocType | null;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ type, onClose }) => {
  if (!type) return null;

  const content: Record<LegalDocType, {
    title: string;
    subtitle: string;
    icon: typeof Shield;
    text: React.ReactNode;
  }> = {
    privacy: {
      title: 'BHP WORLD Privacy Policy',
      subtitle: 'Our commitment to handling your information responsibly',
      icon: Shield,
      text: (
        <div className="space-y-4 text-sm text-gray-300 leading-relaxed">
          <p>
            At BHP WORLD, we respect your privacy and handle information submitted through this independent visa and network services portal with care and transparency.
          </p>
          <h4 className="font-bold text-white text-base mt-3">1. Information We Collect</h4>
          <p>
            We collect personal information necessary to deliver our services, process job applications, manage investor relationships, facilitate supplier onboarding, and operate our commercial websites. This includes contact details, transactional records, and browsing telemetry where permitted.
          </p>
          <h4 className="font-bold text-white text-base mt-3">2. How We Use Your Data</h4>
          <p>
            Your information is processed to administer shareholder registers, evaluate commercial bids, fulfill statutory disclosure requirements, and ensure digital security across our operations. We never sell your personal data to third parties.
          </p>
          <h4 className="font-bold text-white text-base mt-3">3. Data Security & Retention</h4>
          <p>
            We implement industry-grade technical, physical, and administrative controls to protect information from unauthorized disclosure or breach.
          </p>
        </div>
      ),
    },
    'modern-slavery': {
      title: 'Ethical Standards Statement',
      subtitle: 'Commitment to fair and transparent operations (2026)',
      icon: Scale,
      text: (
        <div className="space-y-4 text-sm text-gray-300 leading-relaxed">
          <p>
            BHP WORLD is committed to ethical practices, fair treatment, and transparency across all services and partner interactions.
          </p>
          <h4 className="font-bold text-white text-base mt-3">Our Zero-Tolerance Standard</h4>
          <p>
            BHP WORLD condemns all forms of forced labor, exploitation, and unfair recruitment practices across its service network.
          </p>
        </div>
      ),
    },
    terms: {
      title: 'Terms of Use',
      subtitle: 'Standard conditions governing the use of BHP WORLD',
      icon: FileCheck,
      text: (
        <div className="space-y-4 text-sm text-gray-300 leading-relaxed">
          <p>
            By accessing or browsing BHP WORLD, you acknowledge that this is an independent, unofficial portal providing document reference and network service utilities. It is not affiliated with BHP Group Limited or any government authority.
          </p>
          <h4 className="font-bold text-white text-base mt-3">Intellectual Property & Trademarks</h4>
          <p>
            Original portal layouts and code are maintained by the portal operator. Any third-party names mentioned in reference documents remain the property of their respective owners.
          </p>
          <h4 className="font-bold text-white text-base mt-3">Verification Disclaimer</h4>
          <p>
            For official confirmation of any government-issued visa or permit, always verify directly through the issuing government authority's official website.
          </p>
        </div>
      ),
    },
    'code-of-conduct': {
      title: 'Our Code of Conduct',
      subtitle: 'Operating with integrity, safety and ethical excellence globally',
      icon: Award,
      text: (
        <div className="space-y-4 text-sm text-gray-300 leading-relaxed">
          <p>
            Our Code of Conduct sets out the commitments and expectations for all our people – employees, directors, and contractors alike. It describes who we are and guides how we work every day.
          </p>
          <h4 className="font-bold text-white text-base mt-3">Core Pillars of Our Code</h4>
          <ul className="list-disc pl-5 space-y-1.5 text-gray-200">
            <li><strong className="text-white">Safety first:</strong> Putting health, psychological well-being, and life above all other considerations.</li>
            <li><strong className="text-white">Integrity:</strong> Zero tolerance for bribery, fraud, corruption, or antitrust violations.</li>
            <li><strong className="text-white">Respect & Inclusion:</strong> Ensuring workplaces free from harassment, discrimination, or bias.</li>
            <li><strong className="text-white">Environmental Stewardship:</strong> Minimizing impact, preserving biodiversity, and respecting water resources.</li>
          </ul>
          <p className="mt-2">
            Anyone can raise concerns safely through our confidential, 24/7 global whistleblower channel, EthicsPoint.
          </p>
        </div>
      ),
    },
    'bhp-foundation': {
      title: 'Community Foundation',
      subtitle: 'Supporting transparent information access and workforce readiness',
      icon: HeartHandshake,
      text: (
        <div className="space-y-4 text-sm text-gray-300 leading-relaxed">
          <p>
            Our community outreach initiatives focus on helping applicants understand documentation workflows and prepare for international opportunities.
          </p>
          <h4 className="font-bold text-white text-base mt-3">Global Program Focus Areas</h4>
          <ul className="list-disc pl-5 space-y-1.5 text-gray-200">
            <li><strong className="text-white">Natural Resource Governance:</strong> Promoting transparency, anti-corruption, and responsible management of public revenues.</li>
            <li><strong className="text-white">Environmental Resilience:</strong> Supporting large-scale conservation of forests, oceans, and indigenous-managed ecosystems.</li>
            <li><strong className="text-white">Education Equity:</strong> Expanding access to high-quality science, mathematics, and vocational education for underserved youth.</li>
          </ul>
        </div>
      ),
    },
  };

  const current = content[type] || content.privacy;
  const Icon = current.icon;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-[#1B1C1F] border border-[#34373F] text-white rounded-lg shadow-2xl overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2C2F36] bg-[#151618]">
          <div className="flex items-center gap-3">
            <Icon className="w-5 h-5 text-[#F25C05]" />
            <div>
              <h3 className="font-bold text-lg text-white">{current.title}</h3>
              <p className="text-xs text-gray-400">{current.subtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white rounded transition-colors cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 sm:p-8 max-h-[75vh] overflow-y-auto">
          {current.text}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#151618] border-t border-[#2C2F36] flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2 bg-[#F25C05] hover:bg-[#d84e00] text-xs font-bold text-white uppercase rounded transition-colors cursor-pointer"
          >
            Close Document
          </button>
        </div>

      </div>
    </div>
  );
};
