INSERT INTO users (id, username, email, password, updated_at) VALUES -- passwords are bcrypt hashes for '1234'
('77a35abe-e0e4-4304-a802-64d2a6ce4ce5', 'alice', 'alice@example.com', '$2b$10$VZU6x9RGZxhAZ/jMhzI8lODwXnDgLEUJqOpISd1dyp5n.fd2uim8y', 0),
('8becd05d-e45d-4d1f-9a98-1bb39f001e82', 'bob', 'bob@example.com', '$2b$10$VZU6x9RGZxhAZ/jMhzI8lODwXnDgLEUJqOpISd1dyp5n.fd2uim8y', 0),
('f0ff2a15-b801-4360-ad97-319bb3baebec', 'charlie', 'charlie@example.com', '$2b$10$VZU6x9RGZxhAZ/jMhzI8lODwXnDgLEUJqOpISd1dyp5n.fd2uim8y', 0);

INSERT INTO shopping_lists (id, name, owner_id, updated_at) VALUES
('fa842696-c4c0-43f4-81ff-b0b7e929def8', 'Compras', '77a35abe-e0e4-4304-a802-64d2a6ce4ce5', 0),
('a30f45df-54bf-484c-8741-f07f4de7d956', 'Eletrônicos', '8becd05d-e45d-4d1f-9a98-1bb39f001e82', 0),
('389fb267-1833-45e8-8383-1f84f1c9c2f8', 'Festa de Aniversário', 'f0ff2a15-b801-4360-ad97-319bb3baebec', 0);

INSERT INTO list_users (id, list_id, user_id, updated_at) VALUES
('fa842696-c4c0-43f4-81ff-b0b7e929def8:8becd05d-e45d-4d1f-9a98-1bb39f001e82', 'fa842696-c4c0-43f4-81ff-b0b7e929def8', '8becd05d-e45d-4d1f-9a98-1bb39f001e82', 0), -- compartilhado com Bob
('a30f45df-54bf-484c-8741-f07f4de7d956:f0ff2a15-b801-4360-ad97-319bb3baebec', 'a30f45df-54bf-484c-8741-f07f4de7d956', 'f0ff2a15-b801-4360-ad97-319bb3baebec', 0); -- compartilhado com Charlie

INSERT INTO items (id, list_id, name, name_ts, target_count, target_count_ts, owned_p, owned_n, updated_at) VALUES
('8ad8cd01-2e00-4e2c-8f65-9960eb559c43', 'fa842696-c4c0-43f4-81ff-b0b7e929def8', 'Leite', 0, 2, 0, '{"77a35abe-e0e4-4304-a802-64d2a6ce4ce5": 2}'::jsonb, '{"77a35abe-e0e4-4304-a802-64d2a6ce4ce5": 1}'::jsonb, 0),
('30790c3b-0e2d-4b4e-b9a1-6ad59968e1a4', 'fa842696-c4c0-43f4-81ff-b0b7e929def8', 'Pão', 0, 1, 0, '{"77a35abe-e0e4-4304-a802-64d2a6ce4ce5": 3}'::jsonb, '{"77a35abe-e0e4-4304-a802-64d2a6ce4ce5": 3}'::jsonb, 0),
('02fdeb68-55fb-4dd3-aced-2d3fa51aa9fe', 'fa842696-c4c0-43f4-81ff-b0b7e929def8', 'Ovos', 0, 12, 0, '{"77a35abe-e0e4-4304-a802-64d2a6ce4ce5": 6}'::jsonb, '{"77a35abe-e0e4-4304-a802-64d2a6ce4ce5": 0}'::jsonb, 0),
('40dbd7fd-e441-42ce-bfe5-64b4d6d81048', 'a30f45df-54bf-484c-8741-f07f4de7d956', 'Portátil', 0, 1, 0, '{"8becd05d-e45d-4d1f-9a98-1bb39f001e82": 0}'::jsonb, '{"8becd05d-e45d-4d1f-9a98-1bb39f001e82": 0}'::jsonb, 0),
('a750e239-b5ce-4a5b-a926-1f5dfd3731ad', 'a30f45df-54bf-484c-8741-f07f4de7d956', 'Rato', 0, 2, 0, '{"8becd05d-e45d-4d1f-9a98-1bb39f001e82": 2, "f0ff2a15-b801-4360-ad97-319bb3baebec": 0}'::jsonb, '{"8becd05d-e45d-4d1f-9a98-1bb39f001e82": 0, "f0ff2a15-b801-4360-ad97-319bb3baebec": 1}'::jsonb, 0),
('700aa853-4edc-4fa6-ac11-c640c4115924', '389fb267-1833-45e8-8383-1f84f1c9c2f8', 'Balões', 0, 20, 0, '{"f0ff2a15-b801-4360-ad97-319bb3baebec": 22}'::jsonb, '{"f0ff2a15-b801-4360-ad97-319bb3baebec": 1}'::jsonb, 0),
('4a15fd59-ae96-4e32-95da-a94af8c60a38', '389fb267-1833-45e8-8383-1f84f1c9c2f8', 'Bolo', 0, 1, 0, '{"f0ff2a15-b801-4360-ad97-319bb3baebec": 1}'::jsonb, '{"f0ff2a15-b801-4360-ad97-319bb3baebec": 1}'::jsonb, 0);