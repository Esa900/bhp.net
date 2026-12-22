import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, AlertCircle, Loader2, Check, Info } from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../../firebase';
import { AuthUser } from '../../types/auth';
import {
  authenticateUser,
  registerUser,
  authenticateWithFirebaseGoogle,
} from '../../utils/authStorage';

interface LoginGateProps {
  onLoginSuccess: (user: AuthUser) => void;
}

const REMEMBERED_USER_KEY = 'bhp_remembered_username_v1';

const TwilightLandscapeBackdrop: React.FC = () => (
  <div
    className="pointer-events-none fixed inset-0 overflow-hidden select-none"
    aria-hidden="true"
  >
    {/* Sky base gradient */}
    <div
      className="absolute inset-0"
      style={{
        background:
          'linear-gradient(180deg, #562378 0%, #7B3686 24%, #A8508F 48%, #C97697 64%, #9E8BC4 78%, #D8CCF0 100%)',
      }}
    />

    {/* Full-bleed illustrated twilight mountain & winter pine SVG */}
    <svg
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMax slice"
      className="absolute inset-0 w-full h-full"
    >
      <defs>
        <linearGradient id="tlSkyGlow" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#4F1E72" />
          <stop offset="32%" stopColor="#7C3584" />
          <stop offset="56%" stopColor="#B85D8F" />
          <stop offset="72%" stopColor="#DC8E9F" />
          <stop offset="86%" stopColor="#B6B0DF" />
          <stop offset="100%" stopColor="#EFE6FA" />
        </linearGradient>
        <radialGradient id="tlHorizonGlow" cx="50%" cy="62%" r="55%">
          <stop offset="0%" stopColor="#F5A7B8" stopOpacity="0.65" />
          <stop offset="55%" stopColor="#B85792" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#562378" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="tlCloudLight" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#F4B2B8" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#B75E8E" stopOpacity="0.45" />
        </linearGradient>
        <linearGradient id="tlCloudSoft" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#D68AA9" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#7E3978" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id="tlMtnFar" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#803B78" />
          <stop offset="100%" stopColor="#52265F" />
        </linearGradient>
        <linearGradient id="tlMtnMid" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#5E295E" />
          <stop offset="100%" stopColor="#351B4B" />
        </linearGradient>
        <linearGradient id="tlMtnLeft" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A65585" />
          <stop offset="48%" stopColor="#652E64" />
          <stop offset="100%" stopColor="#2F1844" />
        </linearGradient>
        <linearGradient id="tlSnowGround" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#F2E6F7" />
          <stop offset="40%" stopColor="#C8BCE6" />
          <stop offset="100%" stopColor="#9B8FC8" />
        </linearGradient>
        <linearGradient id="tlSnowShadow" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#7B6AAE" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#584C8F" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id="tlPineDark" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#42589C" />
          <stop offset="100%" stopColor="#1D2757" />
        </linearGradient>
        <linearGradient id="tlPineSnow" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#DCE7FF" />
          <stop offset="55%" stopColor="#99B7EA" />
          <stop offset="100%" stopColor="#6688C9" />
        </linearGradient>
        <linearGradient id="tlPineRight" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#B89ED4" />
          <stop offset="55%" stopColor="#6D5E9D" />
          <stop offset="100%" stopColor="#3B316B" />
        </linearGradient>
      </defs>

      {/* Sky */}
      <rect x="0" y="0" width="1440" height="900" fill="url(#tlSkyGlow)" />
      <rect x="0" y="0" width="1440" height="900" fill="url(#tlHorizonGlow)" />

      {/* Subtle dusk clouds */}
      <g opacity="0.5">
        <path
          d="M170 285c22-26 68-22 86 2 18-10 48-2 54 18 22 4 30 22 18 34H152c-20-8-14-44 18-54z"
          fill="#5C2871"
          opacity="0.45"
        />
        <path
          d="M1260 278c20-20 56-16 70 4 20-8 44 6 44 24 14 6 16 22 4 28h-138c-16-10-10-42 20-56z"
          fill="#5C2871"
          opacity="0.45"
        />
      </g>

      {/* Glowing pink clouds left & right */}
      <g>
        <path
          d="M-30 330c34-34 90-26 112 10 30-16 74 0 82 28 24 8 28 32 8 44H-30v-82z"
          fill="url(#tlCloudLight)"
        />
        <path
          d="M1038 292c28-44 92-48 124-12 34-26 92-12 106 24 34 8 42 40 20 58h-264c-24-12-26-50 14-70z"
          fill="url(#tlCloudSoft)"
        />
        <path
          d="M1050 308c20-26 68-28 92-4 26-16 64-6 74 18 16 4 20 20 8 30h-184c-12-8-10-32 10-44z"
          fill="url(#tlCloudLight)"
          opacity="0.72"
        />
      </g>

      {/* Distant mountain silhouettes */}
      <path
        d="M0 540 L120 440 L240 495 L370 390 L520 490 L690 430 L850 485 L1030 395 L1185 468 L1310 380 L1440 465 L1440 700 L0 700 Z"
        fill="url(#tlMtnFar)"
        opacity="0.88"
      />
      {/* Closer purple mountains left & right */}
      <path
        d="M0 520 L135 425 L265 340 L370 420 L485 520 L610 565 L0 640 Z"
        fill="url(#tlMtnLeft)"
      />
      <path
        d="M890 560 L1020 445 L1165 385 L1295 470 L1440 375 L1440 650 L890 650 Z"
        fill="url(#tlMtnMid)"
      />

      {/* Forest treeline silhouettes along valley */}
      <path
        d="M0 580 L25 520 L45 565 L70 500 L95 560 L120 490 L145 555 L180 510 L210 570 L245 515 L280 565 L320 505 L360 570 L395 530 L435 585 L475 545 L515 595 L575 570 L640 605 L710 585 L790 605 L865 560 L920 585 L965 520 L1005 568 L1040 490 L1075 552 L1115 505 L1155 560 L1195 485 L1235 555 L1280 498 L1320 562 L1370 515 L1410 570 L1440 530 L1440 680 L0 680 Z"
        fill="#24153E"
        opacity="0.9"
      />

      {/* Snowy hills base */}
      <path
        d="M0 640 Q260 595 520 645 T1040 625 T1440 615 L1440 900 L0 900 Z"
        fill="url(#tlSnowGround)"
      />
      <path
        d="M0 715 Q340 660 660 725 T1440 675 L1440 900 L0 900 Z"
        fill="#DFD3F3"
        opacity="0.72"
      />
      <path
        d="M780 650 Q1050 615 1440 655 L1440 735 Q1140 695 820 710 Z"
        fill="#FAF2FF"
        opacity="0.65"
      />
      <path
        d="M0 790 Q360 725 790 795 T1440 745 L1440 900 L0 900 Z"
        fill="#B6A8DA"
        opacity="0.55"
      />
      {/* Cast shadows under right pines */}
      <ellipse cx="1140" cy="706" rx="115" ry="20" fill="url(#tlSnowShadow)" />
      <ellipse cx="1290" cy="726" rx="140" ry="24" fill="url(#tlSnowShadow)" />
      <ellipse cx="220" cy="835" rx="220" ry="30" fill="url(#tlSnowShadow)" />

      {/* Midground snowy pines on right */}
      <g transform="translate(1080, 505)">
        <path d="M55 0 L108 115 L78 108 L118 190 L55 182 L-8 190 L32 108 L2 115 Z" fill="url(#tlPineRight)" />
        <path d="M55 0 L86 68 L58 64 L80 120 L55 106 L34 114 L46 66 L26 70 Z" fill="#E8D8F8" opacity="0.68" />
      </g>
      <g transform="translate(1205, 455)">
        <path d="M72 0 L138 140 L98 130 L152 245 L72 232 L-8 245 L46 130 L6 140 Z" fill="url(#tlPineRight)" opacity="0.92" />
        <path d="M72 0 L114 82 L80 76 L108 152 L72 135 L46 145 L62 84 L36 86 Z" fill="#EFE4FA" opacity="0.65" />
      </g>
      <g transform="translate(1015, 550) scale(0.72)">
        <path d="M55 0 L108 115 L78 108 L118 190 L55 182 L-8 190 L32 108 L2 115 Z" fill="#463D78" opacity="0.88" />
        <path d="M55 0 L84 62 L58 58 L76 112 L55 102 L32 108 L44 62 L28 66 Z" fill="#C4B6E8" opacity="0.58" />
      </g>

      {/* Foreground snowy pine tree — far left */}
      <g transform="translate(-55, 430)">
        <path
          d="M150 0 L240 165 L195 152 L280 285 L220 268 L315 415 L150 398 L-20 415 L70 270 L10 285 L95 152 L50 165 Z"
          fill="url(#tlPineDark)"
        />
        <path
          d="M150 0 L225 142 L180 128 L255 250 L195 234 L270 345 L178 320 L150 285 L120 330 L45 352 L112 238 L62 248 L128 130 L88 140 Z"
          fill="url(#tlPineSnow)"
          opacity="0.92"
        />
        <path
          d="M150 12 L195 105 L165 96 L205 185 L162 172 L150 245 L138 172 L100 186 L132 100 L110 108 Z"
          fill="#F0F5FF"
          opacity="0.55"
        />
      </g>

      {/* Foreground snowy pine — bottom left secondary */}
      <g transform="translate(155, 580) scale(0.75)">
        <path
          d="M120 0 L195 145 L155 135 L225 265 L120 250 L15 265 L85 135 L45 145 Z"
          fill="#30417D"
        />
        <path
          d="M120 0 L182 122 L145 112 L202 215 L145 198 L120 175 L88 202 L48 215 L96 112 L68 122 Z"
          fill="#B6CBF3"
          opacity="0.86"
        />
      </g>

      {/* Distant wooden chalet roof peek on right edge */}
      <g transform="translate(1330, 520)">
        <path d="M0 70 L95 -20 L140 15 L140 110 L0 110 Z" fill="#4B2867" />
        <path d="M-8 72 L95 -26 L145 10 L132 22 L95 -8 L10 78 Z" fill="#E8D8F8" opacity="0.8" />
      </g>
    </svg>
  </div>
);

export const LoginGate: React.FC<LoginGateProps> = ({ onLoginSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');

  // Sign In state
  const [loginIdentifier, setLoginIdentifier] = useState(() => {
    try {
      return window.localStorage?.getItem(REMEMBERED_USER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(window.localStorage?.getItem(REMEMBERED_USER_KEY));
    } catch {
      return false;
    }
  });
  const [showForgotInfo, setShowForgotInfo] = useState(false);

  // Sign Up state
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!rememberMe) {
      try {
        window.localStorage?.removeItem(REMEMBERED_USER_KEY);
      } catch {
        // ignore storage restrictions
      }
    }
  }, [rememberMe]);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setErrorMessage('');
    setShowForgotInfo(false);
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage('');
    setShowForgotInfo(false);
    setIsSubmitting(true);
    try {
      const res = await authenticateUser(loginIdentifier, loginPassword);
      if (res.success && res.user) {
        try {
          if (rememberMe && loginIdentifier.trim()) {
            window.localStorage?.setItem(REMEMBERED_USER_KEY, loginIdentifier.trim());
          } else {
            window.localStorage?.removeItem(REMEMBERED_USER_KEY);
          }
        } catch {
          // ignore
        }
        onLoginSuccess(res.user);
      } else {
        setErrorMessage(res.message || 'Invalid username/email or password.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage('');

    const cleanUsername = regUsername.trim();
    if (cleanUsername.length < 3) {
      setErrorMessage('Username must be at least 3 characters long.');
      return;
    }
    if (regPassword.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await registerUser(cleanUsername, undefined, regPassword);
      if (res.success && res.user) {
        onLoginSuccess(res.user);
      } else {
        setErrorMessage(res.message || 'Unable to create account.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isGoogleLoading || isSubmitting) return;
    setErrorMessage('');
    setShowForgotInfo(false);
    setIsGoogleLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const idToken = await result.user.getIdToken();
      const verified = await authenticateWithFirebaseGoogle(idToken);
      if (verified.success && verified.user) {
        onLoginSuccess(verified.user);
      } else {
        setErrorMessage(verified.message || 'Google sign-in could not be verified.');
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMessage('Google sign-in was cancelled.');
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMessage(
          'This domain is not yet authorized for Google Sign-In. Please sign in with your username and password or ask the administrator to add this domain in Firebase Console.'
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMessage(
          'Google Sign-In popup was blocked by your browser. Please allow popups for this site and try again.'
        );
      } else {
        setErrorMessage(
          'Google Sign-In is currently unavailable. Please try again later or sign in using your username and password.'
        );
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-8 sm:p-6 relative overflow-hidden select-none text-white">
      <TwilightLandscapeBackdrop />

      {/* Centered frosted-glass auth card */}
      <div className="relative z-10 w-full max-w-[400px]">
        <div
          className="rounded-[22px] border border-white/60 px-7 sm:px-10 py-9 sm:py-11 backdrop-blur-md shadow-[0_24px_70px_rgba(32,12,58,0.45)]"
          style={{
            background:
              'linear-gradient(180deg, rgba(160, 68, 160, 0.36) 0%, rgba(132, 66, 152, 0.30) 52%, rgba(176, 168, 224, 0.42) 100%)',
          }}
        >
          <h1
            className="text-center text-[30px] sm:text-[34px] font-extrabold tracking-tight text-white mb-7"
            style={{ textShadow: '0 2px 14px rgba(45, 16, 72, 0.32)' }}
          >
            {mode === 'login' ? 'Login' : 'Register'}
          </h1>

          {errorMessage && (
            <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-red-950/55 border border-red-200/45 text-xs text-red-50 flex items-start gap-2 backdrop-blur-sm">
              <AlertCircle className="w-4 h-4 text-red-200 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {showForgotInfo && mode === 'login' && (
            <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-white/18 border border-white/40 text-xs text-white flex items-start gap-2 backdrop-blur-sm">
              <Info className="w-4 h-4 text-white shrink-0 mt-0.5" />
              <span>Please contact your BHP WORLD administrator to reset your password.</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleSignInSubmit} className="space-y-6">
              {/* Username / Email underline field */}
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-[15px] font-semibold text-white/95 mb-1.5"
                >
                  Username or Email
                </label>
                <input
                  id="login-identifier"
                  type="text"
                  required
                  autoFocus={!loginIdentifier}
                  autoComplete="username"
                  value={loginIdentifier}
                  onChange={(e) => {
                    setLoginIdentifier(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  className="bhp-glass-input w-full bg-transparent border-0 border-b-2 border-white/85 focus:border-white py-2 px-0 text-[15px] text-white placeholder-white/50 outline-none transition-colors rounded-none"
                />
              </div>

              {/* Password underline field */}
              <div>
                <label
                  htmlFor="login-password"
                  className="block text-[15px] font-semibold text-white/95 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showLoginPassword ? 'text' : 'password'}
                    required
                    autoFocus={Boolean(loginIdentifier)}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    className="bhp-glass-input w-full bg-transparent border-0 border-b-2 border-white/85 focus:border-white py-2 pr-9 pl-0 text-[15px] text-white placeholder-white/50 outline-none transition-colors rounded-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 text-white/80 hover:text-white cursor-pointer p-1 transition-colors"
                    tabIndex={-1}
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                  >
                    {showLoginPassword ? (
                      <EyeOff className="w-[18px] h-[18px]" />
                    ) : (
                      <Eye className="w-[18px] h-[18px]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Remember Me + Forget Password */}
              <div className="flex items-center justify-between gap-3 pt-1 text-[13px] sm:text-sm text-white">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none whitespace-nowrap">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={rememberMe}
                    onClick={() => setRememberMe((prev) => !prev)}
                    className={`w-4 h-4 rounded-[3px] flex items-center justify-center border border-white transition-colors cursor-pointer shrink-0 ${
                      rememberMe ? 'bg-white text-[#5E2978]' : 'bg-white/95 text-transparent'
                    }`}
                  >
                    {rememberMe && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>
                  <span className="font-medium text-white/95">Remember Me</span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowForgotInfo((prev) => !prev)}
                  className="font-bold text-white hover:underline cursor-pointer whitespace-nowrap"
                >
                  Forget Password
                </button>
              </div>

              {/* Primary white pill button */}
              <button
                type="submit"
                disabled={isSubmitting || isGoogleLoading}
                className="w-full py-3 mt-1 rounded-full bg-white hover:bg-white/90 active:scale-[0.99] disabled:opacity-65 text-[#14101F] font-bold text-[15px] shadow-[0_8px_24px_rgba(32,12,58,0.22)] transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#5E2978]" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <span>Log in</span>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-5">
              {/* Username underline field */}
              <div>
                <label
                  htmlFor="reg-username"
                  className="block text-[15px] font-semibold text-white/95 mb-1.5"
                >
                  Username
                </label>
                <input
                  id="reg-username"
                  type="text"
                  required
                  autoFocus
                  minLength={3}
                  autoComplete="username"
                  value={regUsername}
                  onChange={(e) => {
                    setRegUsername(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  className="bhp-glass-input w-full bg-transparent border-0 border-b-2 border-white/85 focus:border-white py-2 px-0 text-[15px] text-white placeholder-white/50 outline-none transition-colors rounded-none"
                />
              </div>

              {/* Password underline field */}
              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-[15px] font-semibold text-white/95 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => {
                      setRegPassword(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    className="bhp-glass-input w-full bg-transparent border-0 border-b-2 border-white/85 focus:border-white py-2 pr-9 pl-0 text-[15px] text-white placeholder-white/50 outline-none transition-colors rounded-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((prev) => !prev)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 text-white/80 hover:text-white cursor-pointer p-1 transition-colors"
                    tabIndex={-1}
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                  >
                    {showRegPassword ? (
                      <EyeOff className="w-[18px] h-[18px]" />
                    ) : (
                      <Eye className="w-[18px] h-[18px]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Confirm Password underline field */}
              <div>
                <label
                  htmlFor="reg-confirm-password"
                  className="block text-[15px] font-semibold text-white/95 mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id="reg-confirm-password"
                    type={showRegConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={regConfirmPassword}
                    onChange={(e) => {
                      setRegConfirmPassword(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    className="bhp-glass-input w-full bg-transparent border-0 border-b-2 border-white/85 focus:border-white py-2 pr-9 pl-0 text-[15px] text-white placeholder-white/50 outline-none transition-colors rounded-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegConfirmPassword((prev) => !prev)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 text-white/80 hover:text-white cursor-pointer p-1 transition-colors"
                    tabIndex={-1}
                    aria-label={showRegConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showRegConfirmPassword ? (
                      <EyeOff className="w-[18px] h-[18px]" />
                    ) : (
                      <Eye className="w-[18px] h-[18px]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Primary white pill button */}
              <button
                type="submit"
                disabled={isSubmitting || isGoogleLoading}
                className="w-full py-3 mt-2 rounded-full bg-white hover:bg-white/90 active:scale-[0.99] disabled:opacity-65 text-[#14101F] font-bold text-[15px] shadow-[0_8px_24px_rgba(32,12,58,0.22)] transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#5E2978]" />
                    <span>Creating Account...</span>
                  </>
                ) : (
                  <span>Register</span>
                )}
              </button>
            </form>
          )}

          {/* Switch Login / Register link */}
          <p className="mt-6 text-center text-[13px] sm:text-sm text-white/90">
            {mode === 'login' ? (
              <>
                Don&apos;t have an account{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-bold text-white hover:underline cursor-pointer"
                >
                  Register
                </button>
              </>
            ) : (
              <>
                Already have an account{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-bold text-white hover:underline cursor-pointer"
                >
                  Login
                </button>
              </>
            )}
          </p>

          {/* Subtle Google Sign-In option (preserves existing auth method) */}
          <div className="mt-5 pt-4 border-t border-white/25">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleLoading || isSubmitting}
              className="w-full py-2.5 px-4 rounded-full bg-white/18 hover:bg-white/28 disabled:opacity-60 border border-white/45 text-white text-xs sm:text-[13px] font-semibold flex items-center justify-center gap-2.5 transition-all cursor-pointer backdrop-blur-sm"
            >
              {isGoogleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-white" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                  />
                </svg>
              )}
              <span>{isGoogleLoading ? 'Connecting Google...' : 'Sign in with Google'}</span>
            </button>
          </div>
        </div>

        {/* Quiet non-affiliation notice beneath card */}
        <p className="mt-4 text-center text-[11px] text-white/80 drop-shadow-[0_1px_4px_rgba(24,8,45,0.6)]">
          BHP WORLD · Independent portal, not affiliated with BHP Group Limited or any government agency.
        </p>
      </div>
    </div>
  );
};
