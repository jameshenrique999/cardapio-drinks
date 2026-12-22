# Cardápio de Drinks

Cardápio digital com pedidos em tempo real para um evento particular.

- Cardápio: `https://jameshenrique999.github.io/cardapio-drinks/`
- Painel: `https://jameshenrique999.github.io/cardapio-drinks/admin/`

HTML, CSS e JavaScript puros, sem etapa de build. O Supabase cuida do banco, do login e do tempo real. Fontes, fotos e biblioteca do Supabase ficam no próprio repositório.

## Configurar o Supabase

1. Crie um projeto em <https://supabase.com/dashboard> (plano gratuito, região São Paulo).
2. **SQL Editor > New query**: cole todo o `supabase/schema.sql` e clique em **Run**.
3. **Authentication > Users > Add user > Create new user**:
   - E-mail: `james@admin.com` (é só um identificador interno; não use a recuperação de senha por e-mail, porque esse domínio não é seu)
   - Senha: a que você escolher, com 6 caracteres ou mais. O Supabase recusa `admin`, que tem 5.
   - Marque **Auto Confirm User**.
4. **SQL Editor**: rode `supabase/admin.sql`. O resultado precisa mostrar uma linha com o e-mail acima.
5. **Authentication > Sign In / Providers**: desligue **Allow new users to sign up**.
6. **Project Settings > API Keys**: copie a chave **publishable** (ou `anon`). A URL do projeto fica em **Data API**.
7. Preencha `js/config.js`:

   ```js
   export const SUPABASE_URL = "https://SEU-PROJETO.supabase.co";
   export const SUPABASE_KEY = "sb_publishable_...";
   ```

Essas duas informações podem ficar públicas: quem protege os dados é o RLS. Nunca use aqui a chave `secret` ou `service_role`.

## Publicar no GitHub Pages

1. Envie as alterações para a branch `main`.
2. No repositório: **Settings > Pages > Deploy from a branch**, branch `main`, pasta `/ (root)`.
3. O site atualiza cerca de um minuto depois de cada envio.

## No dia do evento

- Abra `/admin/` no computador e entre com o usuário `james`.
- Clique em qualquer lugar da página até o botão mostrar **Som ligado**. O navegador só libera som depois de um clique, e isso se repete a cada recarga.
- Deixe o computador sem suspender. Se a conexão cair, o painel se recupera e também consulta os pedidos a cada 15 segundos.
- O plano gratuito do Supabase pausa projetos sem uso por cerca de uma semana. Abra o painel do Supabase na véspera e confirme que o projeto está ativo.

Para apagar os pedidos de teste e recomeçar do número 1 (não tem volta), rode no SQL Editor:

```sql
truncate public.orders restart identity;
```

## Alterar

- **Senha:** botão **Alterar senha** no painel. Se esquecer, defina outra pelo Supabase, em Authentication > Users.
- **Foto:** troque o arquivo em `img/` mantendo o nome.
- **Texto e ingredientes:** `js/drinks.js`.
- **Nome e modo de preparo:** final do `supabase/schema.sql`, e rode o arquivo de novo.

## Segurança

- Visitantes só executam a função `create_order`, que valida nome, drinks, quantidade (1 a 10) e observação (até 200 letras). Eles não leem, alteram nem apagam pedidos.
- Só usuários da tabela `admins` leem pedidos e modos de preparo e alteram o status. Ter um login não basta.
- O modo de preparo não aparece no cardápio, mas está no `schema.sql`, visível para quem abrir este repositório público.

Fotos: veja `img/CREDITOS.md`.
