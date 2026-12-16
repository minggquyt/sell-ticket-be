const { query } = require('../config/database');

const findByEmail = (email) => {
  return query('SELECT id FROM public.users WHERE lower(email) = $1 LIMIT 1', [email]);
};

const createUser = ({ email, passwordHash, fullName, phone, role }) => {
  return query(
    `INSERT INTO public.users (email, password, full_name, phone, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, email, full_name, role, phone`,
    [email, passwordHash, fullName, phone, role],
  );
};

const findForLogin = (email) => {
  return query(
    `SELECT id, email, full_name, password, role, phone
     FROM public.users WHERE lower(email) = $1 LIMIT 1`,
    [email],
  );
};

const findIdentity = (id) => {
  return query('SELECT id, email, role FROM public.users WHERE id = $1', [id]);
};

module.exports = { findByEmail, createUser, findForLogin, findIdentity };
