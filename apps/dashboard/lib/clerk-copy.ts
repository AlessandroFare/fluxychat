/** Fluxychat-specific Clerk UI copy (sign-in / sign-up). */
export const clerkLocalization = {
  signIn: {
    start: {
      title: "Sign in to Fluxychat",
      subtitle: "Operator console for your chat deployment",
    },
  },
  signUp: {
    start: {
      title: "Create your Fluxychat account",
      subtitle: "Hosted beta. You get a project and API keys after you sign up.",
    },
  },
  socialButtonsBlockButton: "Continue with {{provider|titleize}}",
  dividerText: "or",
  formFieldLabel__emailAddress: "Email",
  formFieldLabel__password: "Password",
  formButtonPrimary: "Continue",
  footerActionLink__signIn: "Sign in",
  footerActionLink__signUp: "Sign up",
};

export const clerkAuthAppearance = {
  variables: {
    colorPrimary: "var(--brand-text)",
    colorPrimaryForeground: "var(--clerk-primary-foreground)",
    colorText: "var(--text-primary)",
    colorTextSecondary: "var(--text-muted)",
    colorBackground: "var(--surface-card)",
    colorInputBackground: "var(--surface-muted)",
    colorInputText: "var(--text-primary)",
    colorNeutral: "var(--clerk-border)",
    colorDanger: "var(--destructive)",
    colorSuccess: "var(--success)",
    borderRadius: "var(--radius)",
    fontFamily: "var(--fx-sans, system-ui, sans-serif)",
  },
  elements: {
    card: "w-full",
    headerTitle: "font-heading text-xl",
    headerSubtitle: "text-sm",
    formButtonPrimary: "font-medium",
    footerActionLink: "font-medium",
  },
} as const;

