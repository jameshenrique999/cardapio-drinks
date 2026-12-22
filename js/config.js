// Única configuração do projeto. As duas informações são públicas por natureza:
// Supabase > Project Settings > API Keys (chave "publishable" ou "anon").
// NUNCA coloque aqui a chave "secret" ou "service_role".
export const SUPABASE_URL = "https://zrrktpjoikbymxndtbsr.supabase.co";
export const SUPABASE_KEY = "sb_publishable_9STHpLVunMXqMIHa_6m2mg_Im6a9fLm";

// O Supabase Auth só entende e-mail. Aqui o usuário curto vira o e-mail da conta.
export const ADMIN_USERS = { james: "james@drinks.example.com" };

export const configured = Boolean(SUPABASE_URL && SUPABASE_KEY);
