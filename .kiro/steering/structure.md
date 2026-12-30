# Structure
- `backend/src/{config,models,routes,services,middleware,integrations,utils,scripts}`; `backend/tests`.
  Routes validate input (Zod) and call services; services hold business logic and always scope by cafeId.
- `frontend/src/{api,components,context,layouts,pages/{public,auth,owner,pos,customer,admin},styles,utils}`.
- `frontend/public/images` — locally stored licensed imagery (see CREDITS.md).
- `.kiro/{steering,specs}`.
