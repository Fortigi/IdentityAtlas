// Step 4 of the Risk Profile wizard — generate regex classifiers from the saved
// profile, review the JSON, name the set and (optionally) activate it. Can be
// skipped entirely if the user only wanted to save the profile.
import Button from '@ui/components/ui/Button';
import Field from '@ui/components/ui/Field';
import { inputClass } from '@ui/components/ui/inputStyles';
import JsonViewer from './JsonViewer';
import RiskProfileProgressPanel from './RiskProfileProgressPanel';

export default function RiskProfileClassifiersStep({
  classifiers, genClassifiers, classifierElapsedSec, classifierError,
  classifierName, setClassifierName, activateClassifier, setActivateClassifier,
  savingClassifiers, handleGenerateClassifiers, handleSaveClassifiers,
  onSaved, onClose,
}) {
  return (
    <div className="space-y-4">
      <h3 className="text-base font-semibold text-text">Generate classifiers</h3>
      <p className="text-sm text-text-muted">
        Classifiers are regex patterns that detect high-risk principals by name.
        They're generated from the profile you just saved and applied during scoring.
      </p>
      {!classifiers && (
        <div className="flex gap-2">
          <Button size="lg" onClick={handleGenerateClassifiers} disabled={genClassifiers}>
            {genClassifiers ? `Generating… (${classifierElapsedSec}s)` : 'Generate classifiers'}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => { onSaved?.(); onClose(); }} disabled={genClassifiers}>Skip — done for now</Button>
        </div>
      )}
      {genClassifiers && (
        <RiskProfileProgressPanel title="Generating regex classifiers from the profile…" elapsedSec={classifierElapsedSec}>
          <div>The LLM is translating the profile's regulations, critical roles, and known systems into regex patterns that will match high-risk principals during scoring.</div>
          <div className="opacity-70 mt-2">This typically takes 30–90 seconds with Opus — classifiers are larger than profiles. Switch to Sonnet or Haiku in Admin → Risk Scoring LLM for faster (but less nuanced) output.</div>
        </RiskProfileProgressPanel>
      )}
      {classifierError && <div className="text-sm text-danger mt-2">{classifierError}</div>}
      {classifiers && (
        <>
          <JsonViewer data={classifiers} />
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <Field label="Classifier set name">
                <input value={classifierName} onChange={e => setClassifierName(e.target.value)} className={inputClass('lg', 'w-full mt-1')} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm pb-1.5 text-text">
              <input type="checkbox" checked={activateClassifier} onChange={e => setActivateClassifier(e.target.checked)} />
              Activate
            </label>
          </div>
          <div className="flex justify-between pt-2">
            <Button variant="secondary" size="lg" onClick={handleGenerateClassifiers} disabled={genClassifiers}>Regenerate</Button>
            <Button size="lg" onClick={handleSaveClassifiers} disabled={!classifierName || savingClassifiers}>
              {savingClassifiers ? 'Saving…' : 'Save classifiers →'}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
