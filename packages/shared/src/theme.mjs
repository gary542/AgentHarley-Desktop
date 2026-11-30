/**
 * Canonical Harley Charcoal & Molten Amber Design System Tokens
 * Shared across Desktop App, Chrome Extension Popup, Mobile Web Companion, and docs.
 */

export const CHARCOAL_AMBER_PALETTE = Object.freeze({
  // Charcoal foundations
  bgVoid: '#0C0D10',
  bgSurface: '#121419',
  bgElevated: '#1A1D24',
  bgBorder: '#242833',
  bgHover: '#2B303D',

  // Molten Amber accents
  amberPrimary: '#F59E0B',
  amberBright: '#FBBF24',
  amberDeep: '#D97706',
  amberGlow: '#92400E',
  amberGlass: 'rgba(245, 158, 11, 0.14)',
  amberBorder: 'rgba(245, 158, 11, 0.28)',
  amberGlowSoft: 'rgba(245, 158, 11, 0.08)',

  // Typography
  textPrimary: '#F3F4F6',
  textSecondary: '#9CA3AF',
  textMuted: '#6B7280',

  // Semantic statuses
  statusSuccess: '#10B981',
  statusWarning: '#F59E0B',
  statusDanger: '#EF4444',
  statusInfo: '#38BDF8',
});

export const MOTION_TOKENS = Object.freeze({
  easeOutExpo: 'cubic-bezier(0.16, 1, 0.3, 1)',
  easeInOutSine: 'cubic-bezier(0.37, 0, 0.63, 1)',
  durationFast: '180ms',
  durationBase: '320ms',
  durationSlow: '520ms',
  durationAmbient: '8s',
});

export const THEME_CSS_VARIABLES = `:root {
  --harley-bg-void: ${CHARCOAL_AMBER_PALETTE.bgVoid};
  --harley-bg-surface: ${CHARCOAL_AMBER_PALETTE.bgSurface};
  --harley-bg-elevated: ${CHARCOAL_AMBER_PALETTE.bgElevated};
  --harley-bg-border: ${CHARCOAL_AMBER_PALETTE.bgBorder};
  --harley-bg-hover: ${CHARCOAL_AMBER_PALETTE.bgHover};

  --harley-amber: ${CHARCOAL_AMBER_PALETTE.amberPrimary};
  --harley-amber-bright: ${CHARCOAL_AMBER_PALETTE.amberBright};
  --harley-amber-deep: ${CHARCOAL_AMBER_PALETTE.amberDeep};
  --harley-amber-glow: ${CHARCOAL_AMBER_PALETTE.amberGlow};
  --harley-amber-glass: ${CHARCOAL_AMBER_PALETTE.amberGlass};
  --harley-amber-border: ${CHARCOAL_AMBER_PALETTE.amberBorder};
  --harley-amber-glow-soft: ${CHARCOAL_AMBER_PALETTE.amberGlowSoft};

  --harley-text-primary: ${CHARCOAL_AMBER_PALETTE.textPrimary};
  --harley-text-secondary: ${CHARCOAL_AMBER_PALETTE.textSecondary};
  --harley-text-muted: ${CHARCOAL_AMBER_PALETTE.textMuted};

  --harley-success: ${CHARCOAL_AMBER_PALETTE.statusSuccess};
  --harley-warning: ${CHARCOAL_AMBER_PALETTE.statusWarning};
  --harley-danger: ${CHARCOAL_AMBER_PALETTE.statusDanger};
  --harley-info: ${CHARCOAL_AMBER_PALETTE.statusInfo};

  --harley-ease-out: ${MOTION_TOKENS.easeOutExpo};
  --harley-dur-fast: ${MOTION_TOKENS.durationFast};
  --harley-dur-base: ${MOTION_TOKENS.durationBase};
  --harley-dur-slow: ${MOTION_TOKENS.durationSlow};
  --harley-gradient-amber: linear-gradient(135deg, #FBBF24 0%, #F59E0B 52%, #D97706 100%);
  --harley-gradient-charcoal: linear-gradient(160deg, #1A1D24 0%, #121419 55%, #0C0D10 100%);
  --harley-gradient-fade: radial-gradient(circle at 20% 0%, rgba(245, 158, 11, 0.14), rgba(12, 13, 16, 0) 62%);
}`;

export const THEME_KEYFRAMES_CSS = `@keyframes harleyFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes harleyFadeSlideUp {
  from {
    opacity: 0;
    transform: translateY(10px);
    filter: blur(2px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
    filter: blur(0);
  }
}

@keyframes harleyAmberPulse {
  0%, 100% {
    box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.45);
    opacity: 1;
  }
  50% {
    box-shadow: 0 0 0 10px rgba(245, 158, 11, 0);
    opacity: 0.85;
  }
}

@keyframes harleyAmbientSweep {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}

@keyframes harleyGlowBreathe {
  0%, 100% { filter: drop-shadow(0 0 6px rgba(245, 158, 11, 0.35)); }
  50% { filter: drop-shadow(0 0 14px rgba(251, 191, 36, 0.65)); }
}`;

export function getHarleyThemeStylesheet() {
  return `${THEME_CSS_VARIABLES}\n\n${THEME_KEYFRAMES_CSS}\n`;
}

export const HARLEY_THEME = Object.freeze({
  name: 'harley-charcoal-amber',
  palette: CHARCOAL_AMBER_PALETTE,
  motion: MOTION_TOKENS,
  cssVariables: THEME_CSS_VARIABLES,
  keyframesCss: THEME_KEYFRAMES_CSS,
});
