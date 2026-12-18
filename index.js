import express from "express";
import { config } from "dotenv";
import pg from "pg";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import path from "path";
import { fileURLToPath } from "url";

config();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET no está definido. Configúralo en el entorno antes de iniciar la app.');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));
app.get("/prueba", (req, res) => {
  res.send("La ruta de prueba funciona");
});

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

pool.on('error', err => {
  console.error('Error en cliente idle de PG:', err);
});

function normalizePositiveInteger(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function normalizeText(value, maxLength) {
  if (typeof value !== 'string' && value !== undefined && value !== null) {
    value = String(value);
  }

  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.length > maxLength) {
    return null;
  }

  return trimmed;
}

// Crear tabla de usuarios si no existe y completar columnas faltantes
async function crearTablaUsuarios() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        nombre VARCHAR(100) NOT NULL,
        apellido VARCHAR(100) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        telefono VARCHAR(30) NOT NULL,
        is_admin BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS password_hash TEXT,
        ADD COLUMN IF NOT EXISTS telefono VARCHAR(30),
        ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
    `);

    console.log("Tabla users lista");
  } catch (error) {
    console.error("Error creando la tabla users:", error);
  }
}

async function asignarAdministradorConfigurado() {
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!adminEmail) return;

  try {
    await pool.query('UPDATE users SET is_admin = TRUE WHERE lower(email) = $1', [adminEmail]);
    console.log('Cuenta administradora configurada');
  } catch (error) {
    console.error('Error configurando la cuenta administradora:', error);
  }
}

async function crearTablaCarrito() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cart_items (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1,
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, product_id)
      );
    `);

    await pool.query(`
      ALTER TABLE cart_items
        ADD COLUMN IF NOT EXISTS product_id INTEGER,
        ADD COLUMN IF NOT EXISTS quantity INTEGER DEFAULT 1,
        ADD COLUMN IF NOT EXISTS added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
    `);

    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS cart_items_user_id_product_id_idx
      ON cart_items (user_id, product_id);
    `);

    console.log("Tabla cart_items lista");
  } catch (error) {
    console.error("Error creando la tabla cart_items:", error);
  }
}

app.get('/products', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, genero AS gender, subcategoria AS subcategory, nombre AS title, precio AS price, precio_original AS "originalPrice", descripcion AS description, imagen_url AS image, imagenes AS images, referencia AS reference FROM productos WHERE referencia IS NOT NULL ORDER BY id DESC'
    );
    res.json({ products: result.rows });
  } catch (error) {
    console.error('Error consultando productos:', error);
    res.status(500).json({ error: 'No fue posible cargar los productos' });
  }
});

function adminMiddleware(req, res, next) {
  const payload = verifyToken(req.cookies.token);
  if (!payload) {
    return res.status(401).json({ error: 'Inicia sesión para continuar' });
  }

  pool.query('SELECT is_admin FROM users WHERE id = $1', [payload.id])
    .then(result => {
      if (!result.rows[0]?.is_admin) {
        return res.status(403).json({ error: 'No tienes permiso para administrar la tienda' });
      }

      req.user = payload;
      next();
    })
    .catch(error => {
      console.error('Error verificando permisos de administrador:', error);
      res.status(500).json({ error: 'No fue posible verificar los permisos' });
    });
}

function normalizeProductInput(body = {}) {
  const gender = normalizeText(body.gender, 20)?.toLowerCase();
  const subcategory = normalizeText(body.subcategory, 60)?.toLowerCase();
  const title = normalizeText(body.title, 120);
  const description = normalizeText(body.description, 250);
  const image = normalizeText(body.image, 2000);
  const price = Number(body.price);
  const originalPrice = body.originalPrice === '' || body.originalPrice === null || body.originalPrice === undefined
    ? null
    : Number(body.originalPrice);
  const reference = normalizeText(body.reference, 60) || `V7-${Date.now()}`;
  const images = Array.isArray(body.images)
    ? body.images.map(value => normalizeText(value, 2000)).filter(Boolean).slice(0, 8)
    : [];

  const isSafeUrl = value => {
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch (error) {
      return false;
    }
  };

  if (!['men', 'women'].includes(gender) || !subcategory || !title || !description) return null;
  if (!Number.isFinite(price) || price <= 0) return null;
  if (originalPrice !== null && (!Number.isFinite(originalPrice) || originalPrice <= 0)) return null;
  if (!isSafeUrl(image) || images.some(value => !isSafeUrl(value))) return null;

  return { gender, subcategory, title, description, image, price, originalPrice, reference, images };
}

app.get('/admin/products', adminMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, genero AS gender, subcategoria AS subcategory, nombre AS title, precio AS price, precio_original AS "originalPrice", descripcion AS description, imagen_url AS image, imagenes AS images, referencia AS reference FROM productos ORDER BY id DESC'
    );
    res.json({ products: result.rows });
  } catch (error) {
    console.error('Error consultando catálogo de administración:', error);
    res.status(500).json({ error: 'No fue posible cargar los productos' });
  }
});

app.post('/admin/products', adminMiddleware, async (req, res) => {
  const product = normalizeProductInput(req.body);
  if (!product) return res.status(400).json({ error: 'Revisa los datos del producto' });

  try {
    const result = await pool.query(
      `INSERT INTO productos (genero, subcategoria, nombre, precio, precio_original, descripcion, imagen_url, imagenes, referencia)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
       RETURNING id, genero AS gender, subcategoria AS subcategory, nombre AS title, precio AS price, precio_original AS "originalPrice", descripcion AS description, imagen_url AS image, imagenes AS images, referencia AS reference`,
      [product.gender, product.subcategory, product.title, product.price, product.originalPrice, product.description, product.image, JSON.stringify(product.images), product.reference]
    );
    res.status(201).json({ product: result.rows[0] });
  } catch (error) {
    console.error('Error creando producto:', error);
    res.status(500).json({ error: 'No fue posible guardar el producto. Verifica que la referencia no esté repetida.' });
  }
});

app.put('/admin/products/:id', adminMiddleware, async (req, res) => {
  const productId = normalizePositiveInteger(req.params.id);
  const product = normalizeProductInput(req.body);
  if (!productId || !product) return res.status(400).json({ error: 'Revisa los datos del producto' });

  try {
    const result = await pool.query(
      `UPDATE productos SET genero = $1, subcategoria = $2, nombre = $3, precio = $4,
       precio_original = $5, descripcion = $6, imagen_url = $7, imagenes = $8::jsonb, referencia = $9
       WHERE id = $10
       RETURNING id, genero AS gender, subcategoria AS subcategory, nombre AS title, precio AS price, precio_original AS "originalPrice", descripcion AS description, imagen_url AS image, imagenes AS images, referencia AS reference`,
      [product.gender, product.subcategory, product.title, product.price, product.originalPrice, product.description, product.image, JSON.stringify(product.images), product.reference, productId]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'No se encontró el producto' });
    res.json({ product: result.rows[0] });
  } catch (error) {
    console.error('Error actualizando producto:', error);
    res.status(500).json({ error: 'No fue posible actualizar el producto' });
  }
});

app.delete('/admin/products/:id', adminMiddleware, async (req, res) => {
  const productId = normalizePositiveInteger(req.params.id);
  if (!productId) return res.status(400).json({ error: 'Producto inválido' });

  try {
    const result = await pool.query('DELETE FROM productos WHERE id = $1', [productId]);
    if (!result.rowCount) return res.status(404).json({ error: 'No se encontró el producto' });
    res.json({ message: 'Producto eliminado' });
  } catch (error) {
    console.error('Error eliminando producto:', error);
    res.status(500).json({ error: 'No fue posible eliminar el producto' });
  }
});

// Comprobar conexión con PostgreSQL
app.get("/ping", async (req, res) => {
  try {
    const result = await pool.query("SELECT NOW()");

    res.send(`Base de datos funcionando: ${result.rows[0].now}`);
  } catch (error) {
    console.error(error);
    res.status(500).send("Error conectando con la base de datos");
  }
});

// Registrar usuario
app.post("/register", async (req, res) => {
  try {
    const {
      nombre,
      apellido,
      email,
      password,
      telefono
    } = req.body;

    const safeNombre = normalizeText(nombre, 100);
    const safeApellido = normalizeText(apellido, 100);
    const safeEmail = normalizeText(email, 255)?.toLowerCase();
    const safeTelefono = normalizeText(telefono, 30);

    if (!safeNombre || !safeApellido || !safeEmail || !password || !safeTelefono) {
      return res.status(400).json({
        error: "Todos los campos son obligatorios y cumplen el formato válido"
      });
    }

    if (typeof password !== 'string' || password.trim().length < 6) {
      return res.status(400).json({
        error: "La contraseña debe tener al menos 6 caracteres"
      });
    }

    const usuarioExistente = await pool.query(
      "SELECT id FROM users WHERE email = $1",
      [safeEmail]
    );

    if (usuarioExistente.rows.length > 0) {
      return res.status(409).json({
        error: "El correo ya está registrado"
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO users
       (nombre, apellido, email, password_hash, telefono)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, nombre, apellido, email, telefono, is_admin, created_at`,
      [
        safeNombre,
        safeApellido,
        safeEmail,
        passwordHash,
        safeTelefono
      ]
    );

    const usuario = result.rows[0];
    const token = jwt.sign({ id: usuario.id, email: usuario.email }, JWT_SECRET, { expiresIn: '24h' });

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24
    });

    res.status(201).json({
      mensaje: "Usuario registrado correctamente",
      usuario
    });

  } catch (error) {
    console.error("Error registrando usuario:", error);

    res.status(500).json({
      error: "Error interno del servidor"
    });
  }
});

function getCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24
  };
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    return null;
  }
}

function authMiddleware(req, res, next) {
  const token = req.cookies.token;
  if (!token) {
    return res.status(401).json({ error: 'No autenticado' });
  }

  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Token inválido' });
  }

  req.user = payload;
  next();
}

app.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const safeEmail = email?.trim().toLowerCase();

    if (!safeEmail || !password) {
      return res.status(400).json({ error: 'Email y contraseña son obligatorios' });
    }

    const result = await pool.query(
      'SELECT id, nombre, apellido, email, password_hash, telefono, is_admin FROM users WHERE email = $1',
      [safeEmail]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }

    const usuario = result.rows[0];
    const passwordMatch = await bcrypt.compare(password, usuario.password_hash);

    if (!passwordMatch) {
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }

    const token = jwt.sign({ id: usuario.id, email: usuario.email }, JWT_SECRET, { expiresIn: '24h' });

    res.cookie('token', token, getCookieOptions());
    delete usuario.password_hash;

    res.json({
      mensaje: 'Inicio de sesión exitoso',
      usuario
    });
  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

app.get('/me', async (req, res) => {
  const token = req.cookies.token;
  if (!token) {
    return res.status(401).json({ error: 'No autenticado' });
  }

  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Token inválido' });
  }

  try {
    const result = await pool.query(
      'SELECT id, nombre, apellido, email, telefono, is_admin, created_at FROM users WHERE id = $1',
      [payload.id]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Usuario no encontrado' });
    }

    res.json({ usuario: result.rows[0] });
  } catch (error) {
    console.error('Error consultando usuario:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

app.get('/cart', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT product_id, quantity FROM cart_items WHERE user_id = $1 ORDER BY product_id',
      [req.user.id]
    );

    res.json({ cart: result.rows });
  } catch (error) {
    console.error('Error cargando carrito:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

app.post('/cart', authMiddleware, async (req, res) => {
  let client = null;
  let transactionStarted = false;

  try {
    const { productId, quantity, cart } = req.body;

    if (Array.isArray(cart)) {
      const bulkItems = cart
        .map(item => ({
          productId: normalizePositiveInteger(item?.productId),
          quantity: normalizePositiveInteger(item?.quantity) || 1
        }))
        .filter(item => item.productId !== null && item.quantity > 0);

      client = await pool.connect();
      transactionStarted = true;

      await client.query('BEGIN');
      await client.query('DELETE FROM cart_items WHERE user_id = $1', [req.user.id]);

      for (const item of bulkItems) {
        await client.query(
          `INSERT INTO cart_items (user_id, product_id, quantity)
           VALUES ($1, $2, $3)`,
          [req.user.id, item.productId, item.quantity]
        );
      }

      await client.query('COMMIT');
    } else {
      const normalizedProductId = normalizePositiveInteger(productId);
      const safeQuantity = normalizePositiveInteger(quantity) || 1;

      if (!normalizedProductId || safeQuantity < 1) {
        return res.status(400).json({ error: 'Producto o cantidad inválida' });
      }

      await pool.query(
        `INSERT INTO cart_items (user_id, product_id, quantity)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, product_id) DO UPDATE
         SET quantity = cart_items.quantity + EXCLUDED.quantity`,
        [req.user.id, normalizedProductId, safeQuantity]
      );
    }

    const result = await pool.query(
      'SELECT product_id, quantity FROM cart_items WHERE user_id = $1 ORDER BY product_id',
      [req.user.id]
    );

    res.json({ cart: result.rows });
  } catch (error) {
    if (transactionStarted && client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Error haciendo rollback del carrito:', rollbackError);
      }
    }

    console.error('Error guardando carrito:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.patch('/cart', authMiddleware, async (req, res) => {
  try {
    const { productId, quantity } = req.body;
    const normalizedProductId = normalizePositiveInteger(productId);
    const safeQuantity = normalizePositiveInteger(quantity);

    if (!normalizedProductId || !safeQuantity || safeQuantity < 1) {
      return res.status(400).json({ error: 'Producto o cantidad inválida' });
    }

    await pool.query(
      'UPDATE cart_items SET quantity = $1 WHERE user_id = $2 AND product_id = $3',
      [safeQuantity, req.user.id, normalizedProductId]
    );

    const result = await pool.query(
      'SELECT product_id, quantity FROM cart_items WHERE user_id = $1 ORDER BY product_id',
      [req.user.id]
    );

    res.json({ cart: result.rows });
  } catch (error) {
    console.error('Error actualizando carrito:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

app.delete('/cart/:productId', authMiddleware, async (req, res) => {
  try {
    const productId = Number(req.params.productId);

    if (!productId) {
      return res.status(400).json({ error: 'Producto inválido' });
    }

    await pool.query(
      'DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2',
      [req.user.id, productId]
    );

    const result = await pool.query(
      'SELECT product_id, quantity FROM cart_items WHERE user_id = $1 ORDER BY product_id',
      [req.user.id]
    );

    res.json({ cart: result.rows });
  } catch (error) {
    console.error('Error eliminando item del carrito:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

app.post('/logout', (req, res) => {
  res.clearCookie('token', getCookieOptions());
  res.json({ mensaje: 'Sesión cerrada' });
});

const PORT = process.env.PORT || 3000;

async function iniciarServidor() {
  try {
    await crearTablaUsuarios();
    await asignarAdministradorConfigurado();
    await crearTablaCarrito();

    app.listen(PORT, () => {
      console.log(`Servidor funcionando en el puerto ${PORT}`);
    });
  } catch (error) {
    console.error('Error inicializando la base de datos:', error);
    process.exit(1);
  }
}

iniciarServidor();
