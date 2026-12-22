-- Rode DEPOIS de criar o usuário james@drinks.example.com em
-- Authentication > Users > Add user (com "Auto Confirm User" marcado).
-- O resultado deve mostrar uma linha. Se vier vazio, o usuário ainda não existe.

insert into public.admins (user_id)
select id from auth.users where email = 'james@drinks.example.com'
on conflict (user_id) do nothing;

select u.email as administrador
from public.admins a join auth.users u on u.id = a.user_id;
