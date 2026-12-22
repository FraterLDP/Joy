import { FORMS, formOf, type FormId } from "@/data/forms";

/** What a new project is. A novel is chosen until the writer says otherwise. */
export function FormPicker({ form, onPick }: { form: FormId; onPick: (form: FormId) => void }) {
  return (
    <fieldset className="form-picker">
      <legend>What are you writing?</legend>
      <div>
        {FORMS.map((item) => (
          <label key={item.id}>
            <input
              type="radio"
              name="form"
              checked={form === item.id}
              onChange={() => onPick(item.id)}
            />
            <span>{item.name}</span>
          </label>
        ))}
      </div>
      <p className="quiet">{formOf(form).detail}</p>
    </fieldset>
  );
}
