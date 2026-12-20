// Only re-exports the endpoints. Their names are the deployed function names and the URLs the app calls:
// don't rename them.
export { obtenerConsejoPive } from "./endpoints/obtenerConsejoPive";
export { analizarImagenComida } from "./endpoints/analizarImagenComida";
export { calcularMacrosIngredientes } from "./endpoints/calcularMacrosIngredientes";
export { analizarPlanNutricional } from "./endpoints/analizarPlanNutricional";
export { analizarComposicionCorporal } from "./endpoints/analizarComposicionCorporal";
export { analizarPlanEntrenamiento } from "./endpoints/analizarPlanEntrenamiento";
export { generarPlanEntrenamiento } from "./endpoints/generarPlanEntrenamiento";
// Location is turned off for now (Pive Coach plan, 2026-12-20). The endpoint is ready but not exported, so deploying
// doesn't need the GEOCODING_API_KEY secret. To turn it on: set the secret, uncomment this and LOCATION_ENABLED in the app.
// export { resolverUbicacion } from "./endpoints/resolverUbicacion";
export { chatPive } from "./endpoints/chatPive";
export { chatPiveAccion } from "./endpoints/chatPiveAccion";
// Scheduled (Cloud Scheduler), not HTTP
export { consolidarMemoria } from "./endpoints/consolidarMemoria";
