import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import AvatarUploader from "@/components/AvatarUploader";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ControlPanelText } from "./types";
import type { useTwoFactor } from "./useTwoFactor";

type TwoFactorState = ReturnType<typeof useTwoFactor>;

interface ProfileSectionProps {
  t: ControlPanelText;
  avatarUrl?: string | null;
  tokenName: string;
  profileDisplayName?: string | null;
  profileBio?: string | null;
  draftDisplayName: string;
  setDraftDisplayName: (value: string) => void;
  draftBio: string;
  setDraftBio: (value: string) => void;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  isEditing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onProfileSave: (profile: { displayName: string; bio: string }) => Promise<boolean> | void;
  isSavingProfile: boolean;
  twoFactor: TwoFactorState;
  headerTrailing?: ReactNode;
  children?: ReactNode;
}

export function ProfileSection({
  t,
  avatarUrl,
  tokenName,
  profileDisplayName,
  profileBio,
  draftDisplayName,
  setDraftDisplayName,
  draftBio,
  setDraftBio,
  isExpanded,
  onToggleExpanded,
  isEditing,
  onEdit,
  onCancelEdit,
  onProfileSave,
  isSavingProfile,
  twoFactor,
  headerTrailing,
  children,
}: ProfileSectionProps) {
  const name = draftDisplayName.trim() || tokenName || "Soulgraph";

  return (
    <div data-testid="profile-section">
      <div className="flex items-center gap-2">
        <AvatarUploader currentAvatarUrl={avatarUrl} tokenName={tokenName || name} iconOnly />
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight text-white" title={name}>
          {name}
        </p>
        {headerTrailing}
        <button
          type="button"
          onClick={onToggleExpanded}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#848e9c] transition hover:bg-white/5 hover:text-white"
          data-testid="button-toggle-profile-section"
          aria-expanded={isExpanded}
          aria-label={isExpanded ? t.collapse : t.expand}
        >
          <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} />
        </button>
      </div>
      {children}
      {isExpanded ? (
        <div className="mt-2 border-t border-white/10 pt-2">
          {!isEditing ? (
            <div className="space-y-1.5">
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.displayName}</p>
                <p className="mt-0.5 truncate text-[13px] font-medium text-white">{draftDisplayName.trim() || tokenName || "-"}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.about}</p>
                <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[#848e9c]">{draftBio.trim() || "-"}</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={onEdit} className="h-7 border-white/10 bg-transparent text-[12px] text-[#eaecef]">
                {t.editProfile}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="space-y-1">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.displayName}</p>
                <input
                  value={draftDisplayName}
                  onChange={(event) => setDraftDisplayName(event.target.value)}
                  placeholder={t.displayNamePlaceholder}
                  className="w-full rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-[13px] text-white outline-none transition focus:border-[#f0b90b]"
                  data-testid="input-profile-display-name"
                />
              </div>
              <div className="space-y-1">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.bio}</p>
                <Textarea
                  value={draftBio}
                  onChange={(event) => setDraftBio(event.target.value)}
                  placeholder={t.bioPlaceholder}
                  className="min-h-[72px] border-white/10 bg-black/40 text-[13px]"
                  data-testid="textarea-profile-bio"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    const result = await onProfileSave({ displayName: draftDisplayName.trim(), bio: draftBio.trim() });
                    if (result !== false) {
                      onCancelEdit();
                    }
                  }}
                  disabled={isSavingProfile}
                  className="h-7 rounded-md bg-[#f0b90b] px-3 text-[12px] font-semibold text-black disabled:opacity-50"
                  data-testid="button-save-profile"
                >
                  {isSavingProfile ? t.saving : t.save}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftDisplayName(profileDisplayName ?? "");
                    setDraftBio(profileBio ?? "");
                    onCancelEdit();
                  }}
                  className="h-7 rounded-md border border-white/10 px-3 text-[12px] text-[#eaecef]"
                  data-testid="button-cancel-profile"
                >
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
          <TwoFactorPanel t={t} twoFactor={twoFactor} />
        </div>
      ) : null}
    </div>
  );
}

function TwoFactorPanel({ t, twoFactor }: { t: ControlPanelText; twoFactor: ProfileSectionProps["twoFactor"] }) {
  return (
    <div className="mt-2 rounded-md border border-white/10 bg-white/[0.03] p-2.5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.security}</p>
          <p className="mt-0.5 text-[13px] font-medium text-white">{t.twoFactor}</p>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${twoFactor.currentTwoFactorEnabled ? "bg-[#13281f] text-[#20b26c]" : "bg-[#2a1518] text-[#f6465d]"}`}>
          {twoFactor.currentTwoFactorEnabled ? t.twoFactorOn : t.twoFactorOff}
        </span>
      </div>

      {!twoFactor.currentTwoFactorEnabled ? (
        <div className="mt-2 space-y-2">
          <p className="text-[11px] leading-snug text-[#848e9c]">{t.twoFactorSetupHint}</p>
          {!twoFactor.twoFactorSetup ? (
            <Button type="button" size="sm" variant="outline" onClick={twoFactor.handleStartTwoFactorSetup} disabled={twoFactor.isLoadingTwoFactor} className="h-7 border-white/10 bg-transparent text-[12px]">
              {t.twoFactorSetupStart}
            </Button>
          ) : (
            <div className="space-y-2">
              <div className="overflow-hidden rounded-md border border-white/10 bg-white p-2">
                <img src={twoFactor.twoFactorSetup.qrCodeDataUrl} alt="2FA QR" className="mx-auto h-36 w-36 rounded-md" />
              </div>
              <div className="rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.twoFactorSecret}</p>
                <p className="mt-1 break-all font-mono text-[11px] text-white">{twoFactor.twoFactorSetup.secret}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.twoFactorCodeLabel}</p>
                <input
                  value={twoFactor.twoFactorCode}
                  onChange={(event) => twoFactor.setTwoFactorCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder={t.twoFactorCodePlaceholder}
                  className="w-full rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-[13px] text-white outline-none transition focus:border-[#f0b90b]"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" onClick={twoFactor.handleEnableTwoFactor} disabled={twoFactor.isLoadingTwoFactor || twoFactor.twoFactorCode.length !== 6} className="h-7 bg-[#f0b90b] text-[12px] text-black hover:bg-[#f8d12f]">
                  {t.twoFactorEnable}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={twoFactor.cancelTwoFactorSetup} disabled={twoFactor.isLoadingTwoFactor} className="h-7 border-white/10 bg-transparent text-[12px]">
                  {t.cancel}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#848e9c]">{t.twoFactorCodeLabel}</p>
            <input
              value={twoFactor.twoFactorDisableCode}
              onChange={(event) => twoFactor.setTwoFactorDisableCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t.twoFactorCodePlaceholder}
              className="w-full rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-[13px] text-white outline-none transition focus:border-[#f0b90b]"
            />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={twoFactor.handleDisableTwoFactor} disabled={twoFactor.isLoadingTwoFactor || twoFactor.twoFactorDisableCode.length !== 6} className="h-7 border-white/10 bg-transparent text-[12px]">
            {t.twoFactorDisable}
          </Button>
        </div>
      )}
    </div>
  );
}
