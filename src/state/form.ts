import { formOf } from "@/data/forms";
import { useProject } from "@/state/project";

/** The kind of project that is open, with the names it uses. */
export function useForm() {
  return formOf(useProject((state) => state.opened?.manifest.form));
}
