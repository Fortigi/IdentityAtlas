// Step 3 of the Risk Profile wizard — name the profile and choose whether it
// becomes the active one, then persist it via POST /api/risk-profiles.
import Button from '@ui/components/ui/Button';
import Field from '@ui/components/ui/Field';
import { inputClass } from '@ui/components/ui/inputStyles';

export default function RiskProfileSaveStep({
  profileName, setProfileName, makeActive, setMakeActive,
  savingProfile, handleSaveProfile, setStepIdx,
}) {
  return (
    <div className="space-y-4 max-w-md">
      <h3 className="text-base font-semibold text-text">Save profile</h3>
      <Field label="Profile name *">
        <input value={profileName} onChange={e => setProfileName(e.target.value)} className={inputClass('lg', 'w-full mt-1')} />
      </Field>
      <label className="flex items-center gap-2 text-sm text-text">
        <input type="checkbox" checked={makeActive} onChange={e => setMakeActive(e.target.checked)} />
        Make this the active profile
      </label>
      <div className="flex justify-between pt-2">
        <Button variant="secondary" size="lg" onClick={() => setStepIdx(1)}>← Back</Button>
        <Button size="lg" onClick={handleSaveProfile} disabled={!profileName || savingProfile}>
          {savingProfile ? 'Saving…' : 'Save profile →'}
        </Button>
      </div>
    </div>
  );
}
