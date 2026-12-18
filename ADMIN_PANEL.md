# Activar el panel de administración

El panel está disponible en `http://localhost:3000/admin.html` cuando el servidor está iniciado con `npm start`.

## Dar acceso a tu cuenta

1. Registra primero tu cuenta desde el botón **Cuenta** de la tienda, si todavía no tienes una.
2. Detén el servidor en la terminal con `Ctrl + C`.
3. Abre el archivo `.env` en Visual Studio Code y agrega una línea con el mismo correo que usaste para registrarte:

   ```env
   ADMIN_EMAIL=tu-correo-de-la-tienda@example.com
   ```

4. Guarda `.env` y ejecuta `npm start` de nuevo.
5. Abre **http://localhost:3000/admin.html** o usa el botón **Ingresar como administrador** en la barra superior. Ingresa con el correo y la contraseña de esa cuenta.

El servidor asigna el permiso a la cuenta existente que coincide con `ADMIN_EMAIL`. Mantén `.env` fuera del repositorio; ya está ignorado por Git.

## Qué permite el panel

- Crear productos con referencia, categoría, precio, descripción e imágenes.
- Editar los datos de un producto existente.
- Eliminar un producto del catálogo después de confirmar la acción.

Las imágenes se agregan mediante URL `http` o `https`; este panel no sube archivos de imagen.
