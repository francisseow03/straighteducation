// Registration app settings.
window.SE_REG = {
  // Registration API (Supabase edge function "se-register").
  api: "https://nstlufadtuqhmdfyzgwo.supabase.co/functions/v1/se-register",
  // Camp list comes from the main site API, with ../data.json as a fallback.
  campsApi: "https://nstlufadtuqhmdfyzgwo.supabase.co/functions/v1/straight-edu",
  campsFallback: "../data.json",
  // Which form each camp uses. Camps not listed use `defaultForm`.
  // To give a camp its own form: add forms/<id>.json + templates/<id>.docx,
  // then map the camp id here, e.g. "128fd73f-...": "traidhos".
  defaultForm: "standard",
  campForms: {},
  // Public address printed on QR codes.
  publicUrl: "https://straighteducation.com/register/",
};
