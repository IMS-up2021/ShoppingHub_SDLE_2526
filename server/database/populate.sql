INSERT INTO users (id, username, email, password) VALUES
('user-1', 'alice', 'alice@example.com', 'hashedpassword1'),
('user-2', 'bob', 'bob@example.com', 'hashedpassword2'),
('user-3', 'charlie', 'charlie@example.com', 'hashedpassword3');

INSERT INTO shopping_lists (id, name, owner_id) VALUES
('list-1', 'Groceries', 'user-1'),
('list-2', 'Electronics', 'user-2'),
('list-3', 'Party Supplies', 'user-3');

INSERT INTO list_users (list_id, user_id) VALUES
('list-1', 'user-2'), -- shared with Bob
('list-2', 'user-3'); -- shared with Charlie

INSERT INTO items (id, list_id, name, target_count, owned_count) VALUES
('item-1', 'list-1', 'Milk', 2, 1),
('item-2', 'list-1', 'Bread', 1, 2),
('item-3', 'list-1', 'Eggs', 12, 6),
('item-4', 'list-2', 'Laptop', 1, 0),
('item-5', 'list-2', 'Mouse', 2, 2),
('item-6', 'list-3', 'Balloons', 20, 5),
('item-7', 'list-3', 'Cake', 1, 0);
