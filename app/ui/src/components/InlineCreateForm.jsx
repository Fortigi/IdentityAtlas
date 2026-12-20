import { TAG_COLORS } from '@ui/utils/colors';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';

// The inline create form above a list (a tag on the entity lists, a category on the
// business roles page): a name, a colour, Create and Cancel. Create is disabled while
// the name is blank or a request is running; Enter in the name field creates too.
export default function InlineCreateForm({ noun, name, color, busy, onNameChange, onColorChange, onCreate, onCancel }) {
  return (
    <div className="flex items-center gap-2 mb-3 p-3 bg-surface-raised border border-border rounded-lg text-sm">
      <input
        type="text"
        value={name}
        onChange={e => onNameChange(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && onCreate()}
        aria-label={`${noun} name`}
        placeholder={`${noun} name...`}
        className={inputClass('md', 'w-48')}
        autoFocus
      />
      <div className="flex items-center gap-1">
        {TAG_COLORS.map(c => (
          <button
            key={c}
            aria-label={`Colour ${c}`}
            aria-pressed={color === c}
            onClick={() => onColorChange(c)}
            className={`w-5 h-5 rounded-full border-2 ${color === c ? 'border-text scale-110' : 'border-transparent'}`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
      <Button size="action" onClick={onCreate} disabled={!name.trim() || busy}>Create</Button>
      <Button variant="quiet" size="action" onClick={onCancel}>Cancel</Button>
    </div>
  );
}
