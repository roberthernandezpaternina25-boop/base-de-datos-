const statusMessage = document.getElementById('admin-status');
const workspace = document.getElementById('admin-workspace');
const productForm = document.getElementById('admin-product-form');
const productsContainer = document.getElementById('admin-product-list');
const productCount = document.getElementById('admin-product-count');
const formMessage = document.getElementById('admin-form-message');
const formTitle = document.getElementById('admin-form-title');
const saveButton = document.getElementById('admin-save-product');
const cancelEditButton = document.getElementById('admin-cancel-edit');
const loginForm = document.getElementById('admin-login-form');
const loginMessage = document.getElementById('admin-login-message');
const loginButton = document.getElementById('admin-login-submit');

let products = [];
let editingProductId = null;

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showStatus(message, type = '') {
  statusMessage.textContent = message;
  statusMessage.className = `admin-status ${type}`.trim();
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'No fue posible completar la solicitud.');
    error.status = response.status;
    throw error;
  }
  return result;
}

async function enterAdminWorkspace(user) {
  showStatus(`Sesión de administrador: ${user.nombre}`, 'success');
  loginForm.hidden = true;
  workspace.hidden = false;
  await loadProducts();
}

async function checkAccess() {
  try {
    const result = await requestJson('/me');
    if (!result.usuario?.is_admin) {
      showStatus('Esta cuenta no tiene permisos de administrador. Ingresa con la cuenta administradora.', 'error');
      loginForm.hidden = false;
      return;
    }

    await enterAdminWorkspace(result.usuario);
  } catch (error) {
    if (error.status === 401) {
      showStatus('Ingresa con tu cuenta de la tienda configurada como administradora.');
      loginForm.hidden = false;
    } else {
      showStatus(error.message, 'error');
    }
  }
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  loginMessage.textContent = 'Ingresando…';
  loginMessage.classList.remove('admin-error-text');
  loginButton.disabled = true;

  const formData = new FormData(loginForm);
  try {
    const result = await requestJson('/login', {
      method: 'POST',
      body: JSON.stringify({
        email: String(formData.get('email') || '').trim(),
        password: String(formData.get('password') || '')
      })
    });

    if (!result.usuario?.is_admin) {
      loginMessage.textContent = 'Esta cuenta no tiene permisos de administración.';
      loginMessage.classList.add('admin-error-text');
      return;
    }

    loginForm.reset();
    await enterAdminWorkspace(result.usuario);
  } catch (error) {
    loginMessage.textContent = error.message;
    loginMessage.classList.add('admin-error-text');
  } finally {
    loginButton.disabled = false;
  }
});

function renderProducts() {
  productCount.textContent = String(products.length);
  if (!products.length) {
    productsContainer.innerHTML = '<p class="admin-empty">Todavía no hay productos en el catálogo.</p>';
    return;
  }

  productsContainer.innerHTML = products.map(product => `
    <article class="admin-product-card">
      <img src="${escapeHtml(product.image || '')}" alt="" loading="lazy" />
      <div class="admin-product-info">
        <h3>${escapeHtml(product.title || '')}</h3>
        <p>Ref. ${escapeHtml(product.reference || '')} · ${escapeHtml(product.gender === 'women' ? 'Damas' : 'Caballeros')} · ${escapeHtml(product.subcategory || '')}</p>
        <strong>$${escapeHtml(Number(product.price).toFixed(3))}</strong>
      </div>
      <div class="admin-product-actions">
        <button class="btn btn-secondary" type="button" data-action="edit" data-id="${Number(product.id)}">Editar</button>
        <button class="btn admin-delete-button" type="button" data-action="delete" data-id="${Number(product.id)}">Eliminar</button>
      </div>
    </article>
  `).join('');
}

async function loadProducts() {
  productsContainer.innerHTML = '<p class="admin-empty">Cargando productos…</p>';
  try {
    const result = await requestJson('/admin/products');
    products = Array.isArray(result.products) ? result.products : [];
    renderProducts();
  } catch (error) {
    productsContainer.innerHTML = `<p class="admin-empty admin-error-text">${escapeHtml(error.message)}</p>`;
  }
}

function resetProductForm() {
  editingProductId = null;
  productForm.reset();
  formTitle.textContent = 'Agregar producto';
  saveButton.textContent = 'Guardar producto';
  cancelEditButton.hidden = true;
  formMessage.textContent = '';
  formMessage.classList.remove('admin-error-text');
}

function beginEditing(product) {
  editingProductId = Number(product.id);
  productForm.elements.reference.value = product.reference || '';
  productForm.elements.title.value = product.title || '';
  productForm.elements.gender.value = product.gender || 'men';
  productForm.elements.subcategory.value = product.subcategory || '';
  productForm.elements.price.value = product.price ?? '';
  productForm.elements.originalPrice.value = product.originalPrice ?? '';
  productForm.elements.description.value = product.description || '';
  productForm.elements.image.value = product.image || '';
  productForm.elements.images.value = Array.isArray(product.images) ? product.images.join('\n') : '';
  formTitle.textContent = 'Editar producto';
  saveButton.textContent = 'Guardar cambios';
  cancelEditButton.hidden = false;
  formMessage.textContent = '';
  productForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

productForm.addEventListener('submit', async event => {
  event.preventDefault();
  formMessage.textContent = editingProductId ? 'Guardando cambios…' : 'Guardando producto…';
  saveButton.disabled = true;

  const formData = new FormData(productForm);
  const product = {
    reference: String(formData.get('reference') || '').trim(),
    title: String(formData.get('title') || '').trim(),
    gender: String(formData.get('gender') || ''),
    subcategory: String(formData.get('subcategory') || '').trim(),
    price: Number(formData.get('price')),
    originalPrice: formData.get('originalPrice') ? Number(formData.get('originalPrice')) : null,
    description: String(formData.get('description') || '').trim(),
    image: String(formData.get('image') || '').trim(),
    images: String(formData.get('images') || '')
      .split(/[\n,]+/)
      .map(value => value.trim())
      .filter(Boolean)
  };

  try {
    await requestJson(editingProductId ? `/admin/products/${editingProductId}` : '/admin/products', {
      method: editingProductId ? 'PUT' : 'POST',
      body: JSON.stringify(product)
    });
    const successMessage = editingProductId ? 'Cambios guardados.' : 'Producto agregado al catálogo.';
    resetProductForm();
    formMessage.textContent = successMessage;
    await loadProducts();
  } catch (error) {
    formMessage.textContent = error.message;
    formMessage.classList.add('admin-error-text');
  } finally {
    saveButton.disabled = false;
  }
});

productsContainer.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const product = products.find(item => Number(item.id) === Number(button.dataset.id));
  if (!product) return;

  if (button.dataset.action === 'edit') {
    beginEditing(product);
    return;
  }

  if (button.dataset.action === 'delete' && window.confirm(`¿Eliminar “${product.title}” del catálogo?`)) {
    button.disabled = true;
    try {
      await requestJson(`/admin/products/${Number(product.id)}`, { method: 'DELETE' });
      if (editingProductId === Number(product.id)) resetProductForm();
      await loadProducts();
    } catch (error) {
      showStatus(error.message, 'error');
      button.disabled = false;
    }
  }
});

cancelEditButton.addEventListener('click', resetProductForm);
document.getElementById('admin-refresh').addEventListener('click', loadProducts);
checkAccess();
