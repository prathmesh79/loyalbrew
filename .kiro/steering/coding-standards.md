# Coding standards
- TypeScript strict; no `any` in business logic where a type is practical.
- Money is integer paise everywhere; format only in the UI (`inr()`).
- Validate every request body/query with Zod. Throw `AppError(status, code, message)`.
- State changes that must happen once use a conditional update or unique index, inside a transaction when several documents change.
- UI: use tokens and shared components; every input has a label; every list has loading, empty and error states.
