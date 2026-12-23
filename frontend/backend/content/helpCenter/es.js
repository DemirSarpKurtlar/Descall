"use strict";

/** Artículos iniciales del centro de ayuda, español. Traducidos de tr.js. */

module.exports = {
  "microphone-not-heard": {
    title: "No se oye mi micrófono",
    summary: "Si tus amigos no te oyen, la causa suele ser un dispositivo equivocado o un permiso desactivado.",
    keywords: ["micrófono", "mic", "no se oye", "no me escuchan", "permiso"],
    body: `Si tus amigos no te oyen, la causa suele ser un dispositivo equivocado o un permiso desactivado. Estos pasos resuelven la mayoría de los casos en pocos minutos.

## Prueba esto primero

1. Comprueba que no estás silenciado
   El icono del micrófono en el panel de abajo a la izquierda no debe estar tachado. Si lo está, tócalo una vez.
2. Elige el micrófono correcto
   En **Ajustes › Voz y video › Dispositivos**, elige el micrófono que usas y pulsa "Actualizar dispositivos".

> Si tu micrófono guardado no está conectado, Descall cambia al micrófono predeterminado y te lo indica con un aviso breve.

## Prueba el micrófono

1. Inicia la prueba de micrófono
   Pulsa "Iniciar prueba" en la misma página. Si la barra de nivel se mueve cuando hablas, Descall recibe tu voz. Con "Escucharte" puedes oírte por los auriculares.
2. Ajusta la sensibilidad de entrada
   La línea de umbral debe quedar por debajo de tu nivel al hablar. Si no te oyen cuando hablas bajo, sube la sensibilidad.

Si pulsar para hablar está activado (solo en la app de escritorio), mantén pulsada la tecla elegida mientras hablas.

## Permisos en el móvil y en el navegador

Descall necesita permiso para usar el micrófono del móvil. Si no lo tiene, verás un aviso al iniciar algo con voz.

> [!warn] En iPhone, si el acceso al micrófono está desactivado, el botón del aviso te lleva directamente a Ajustes. Activa el acceso y vuelve a unirte a la llamada.

En el navegador, pon el permiso del micrófono en "Permitir" desde el candado de la barra de direcciones. En Windows, comprueba en **Configuración › Privacidad y seguridad › Micrófono** que las aplicaciones de escritorio pueden usarlo.

## ¿Sigues sin oírte?

Si tu micrófono funciona en otras apps pero no en Descall, envíanos una solicitud. Añadimos los datos de tu dispositivo y versión por ti.`,
  },

  "cant-hear-others": {
    title: "No oigo a un amigo o su voz se corta",
    summary: "Si no oyes a alguien o su voz se corta, revisa primero tus ajustes y luego tu conexión.",
    keywords: ["no hay sonido", "no oigo", "se corta", "se cae", "altavoz", "auriculares"],
    body: `Si no oyes a un amigo o su voz se corta, revisa primero los ajustes de tu lado y luego tu conexión.

## Si no oyes a nadie

1. Comprueba que no estás ensordecido
   El icono de auriculares en el panel de abajo a la izquierda no debe estar tachado.
2. Elige el altavoz correcto
   En **Ajustes › Voz y video › Dispositivos**, elige tu altavoz o auriculares y pulsa "Reproducir sonido de prueba". Si lo oyes, la salida está bien.
3. Revisa el volumen del altavoz
   Si el volumen de la misma página es muy bajo, súbelo. En iPhone el volumen se ajusta con los botones del teléfono.

## Si no oyes a una persona

Haz clic derecho sobre la persona (en el móvil, mantén pulsado) y revisa su volumen. Si está en cero, la has silenciado; sube el control deslizante.

Si nadie en el canal oye a esa misma persona, lo más probable es que el problema sea su micrófono. Envíale el artículo [No se oye mi micrófono](/es/articles/microphone-not-heard).

## Si la voz se corta

- Descall te vuelve a conectar automáticamente tras un corte breve y mantiene tu lugar en el canal de voz.
- Si tu Wi-Fi es débil, acércate al router o prueba una conexión por cable.
- Las descargas grandes y las VPN pueden cortar la voz; desactívalas un rato y vuelve a probar.
- Si continúa, sal del canal y vuelve a entrar.

> Si solo pasa en una red concreta (centro de estudios, trabajo), esa red puede limitar las llamadas de voz. Indícalo al enviar una solicitud.`,
  },

  "screen-share-no-audio": {
    title: "No se oye el sonido al compartir pantalla",
    summary: "Si los espectadores no oyen tu pantalla compartida, la causa suele ser lo que admite tu sistema o navegador.",
    keywords: ["compartir pantalla", "sonido de la transmisión", "audio del sistema", "compartir audio"],
    body: `Si los espectadores ven lo que compartes pero no lo oyen, la causa suele ser lo que admite tu dispositivo.

## En la app de Windows

La app de Descall para Windows también envía el sonido de la pantalla o ventana que compartes. Para ello necesitas **Windows 10 (versión 2004 o posterior)** o **Windows 11**. En versiones anteriores se comparte solo la imagen y Descall te lo indica una vez.

El sonido de la propia llamada de Descall no se mezcla en la transmisión; los espectadores no oyen sus propias voces.

## En el navegador

1. Empieza a compartir
   Elige una pestaña, una ventana o la pantalla completa en el diálogo.
2. Activa compartir audio
   Marca la casilla de compartir audio en el selector del navegador. Los navegadores envían mejor el sonido al compartir una pestaña; en ventanas o pantallas la opción no existe en todos los sistemas.

## En el móvil

En iPhone no se puede compartir pantalla en llamadas privadas ni en llamadas de grupo. Si compartes desde un ordenador, los espectadores pueden oír el sonido.

> [!warn] Si la pestaña o la app que compartes está silenciada, los espectadores tampoco oyen nada. Revisa el volumen de lo que compartes.

Si todo está bien y sigue sin haber sonido, detén la transmisión y vuelve a empezar. Si el problema continúa, envíanos una solicitud.`,
  },

  "two-step-verification": {
    title: "Activar la verificación en dos pasos",
    summary: "Protege tu cuenta pidiendo, además de la contraseña, un código de una app de autenticación del móvil.",
    keywords: ["2fa", "dos pasos", "autenticador", "código de recuperación", "seguridad"],
    body: `Con la verificación en dos pasos activada, al iniciar sesión se pide un código además de la contraseña. Aunque alguien sepa tu contraseña, no puede entrar sin el código.

## Actívala con una app de autenticación

1. Abre la página de seguridad
   En **Ajustes › Seguridad**, pulsa "Configurar" en la fila "App de autenticación".
2. Escanea el código QR
   Abre la app de autenticación del móvil, añade una cuenta nueva y escanea el código QR de la pantalla. Si no puedes, copia la clave para introducirla a mano.
3. Introduce el código
   Escribe el código de 6 dígitos que aparece bajo "Descall" en la app. Cambia cada 30 segundos.
4. Guarda los códigos de recuperación
   Verás 10 códigos de recuperación. Cada uno sirve una vez y no se vuelve a mostrar; guárdalos en un lugar seguro.

> Si aún no tienes una app, puedes usar una gratuita como Google Authenticator, Microsoft Authenticator o 1Password.

## Al iniciar sesión

Después de la contraseña se te pide el código de la app. "Recordar este dispositivo" omite el segundo paso en ese dispositivo durante 30 días.

> [!warn] Si pierdes el móvil, usa uno de tus códigos de recuperación en lugar del código. Cuando te queden pocos, crea otros en la misma página.

También puedes usar la verificación en dos pasos con un código por correo en lugar de una app; si ambos están activos, se pide el código de la app.`,
  },

  "forgot-password": {
    title: "Olvidé mi contraseña",
    summary: "Usa \"Olvidé mi contraseña\" en la pantalla de inicio de sesión y crea una nueva con el código que llega a tu correo.",
    keywords: ["contraseña", "restablecer contraseña", "no puedo iniciar sesión", "olvidé"],
    body: `Si no recuerdas tu contraseña, puedes crear una nueva con un código enviado al correo de tu cuenta.

## Restablece tu contraseña

1. Abre la pantalla de inicio de sesión
   Pulsa "Olvidé mi contraseña".
2. Indica tu cuenta
   Escribe tu nombre de usuario o el correo de tu cuenta.
3. Introduce el código
   Escribe el código de 6 dígitos del correo. Es válido unos minutos; si no llega, revisa la carpeta de spam.
4. Crea una contraseña nueva
   Escríbela dos veces y guárdala. Ya puedes iniciar sesión con ella.

> Espera un minuto antes de pedir un código nuevo. Si introduces un código incorrecto varias veces seguidas, el restablecimiento se bloquea un tiempo.

## Si inicias sesión con Google o Apple

Si creaste la cuenta con Google o Apple, puede que no tengas contraseña. Sigue entrando con el mismo botón o añade una contraseña con "Olvidé mi contraseña".

## Si tu cuenta no tiene correo

Las cuentas antiguas sin correo no pueden recibir un código. En ese caso, escríbenos con una solicitud de soporte, que puedes abrir sin iniciar sesión; te haremos unas preguntas para confirmar que la cuenta es tuya.`,
  },

  "profile-photo-and-banner": {
    title: "Cambiar la foto de perfil y el banner",
    summary: "Cambia tu foto de perfil y tu banner desde el ordenador, el móvil o eligiendo un GIF.",
    keywords: ["foto de perfil", "avatar", "imagen", "banner", "portada", "gif"],
    body: `Tu foto de perfil y tu banner aparecen en tu tarjeta de perfil, junto a tus mensajes y en las listas de miembros.

## Cambia la foto o el banner

1. Abre los ajustes de perfil
   En **Ajustes › Perfil**, pulsa tu foto de perfil o tu banner.
2. Elige el origen
   Elige un archivo del ordenador, escanea el código QR con el móvil para usar una foto de allí o elige una imagen animada en la pestaña GIF. En iPhone puedes elegir de la fototeca o hacer una foto.
3. Recorta
   Arrastra la imagen, amplía y gírala si hace falta. La vista previa muestra cómo quedará tu tarjeta.
4. Guarda
   Revisa la vista previa final y guarda.

> El banner es un área ancha (3:1). Pon lo importante en el centro de la imagen.

## Consejos

- Puedes usar PNG, JPG, WebP y GIF.
- Si llevas un banner de la tienda, al subir uno propio se quita el de la tienda.
- Tus amigos ven el cambio enseguida; la imagen anterior puede quedarse un rato en caché.`,
  },

  "server-invite-link": {
    title: "Crear un enlace de invitación al servidor",
    summary: "Crea un enlace de invitación con o sin límite para que tus amigos se unan a tu servidor.",
    keywords: ["invitación", "enlace de invitación", "unirse al servidor", "enlace"],
    body: `Con un enlace de invitación tus amigos se unen a tu servidor con un toque. Necesitas permiso para crear invitaciones en el servidor.

## Crea un enlace

1. Abre la ventana de invitación
   Pulsa el nombre del servidor y elige "Invitar personas".
2. Elige los ajustes
   Elige cuánto tiempo es válido el enlace y cuántas veces se puede usar. También puedes dar una membresía temporal.
3. Comparte el enlace
   Pulsa para generar la invitación y copia o comparte el enlace.

El enlace tiene la forma \`descall.com/servers/join/...\`. Quien no tenga cuenta se registra primero y luego entra directamente en tu servidor.

## Gestiona las invitaciones

En la misma ventana ves tus invitaciones activas, cuántas veces se usaron y cuándo caducan.

> [!warn] Alguien expulsado del servidor no puede volver con un enlace de invitación. Para enlaces publicados en sitios públicos, recomendamos un límite de tiempo o de usos.`,
  },

  "roles-and-permissions": {
    title: "Roles y permisos",
    summary: "Usa roles para decidir quién puede hacer qué en tu servidor y permisos de canal para ajustar cada canal.",
    keywords: ["rol", "permiso", "moderador", "permiso de canal", "categoría"],
    body: `Los roles deciden qué pueden hacer los miembros de tu servidor. Un miembro puede tener varios roles.

## Crea un rol

1. Abre los ajustes del servidor
   Pulsa el nombre del servidor y entra en Roles en los ajustes del servidor.
2. Añade un rol nuevo
   Elige el nombre y el color del rol.
3. Elige los permisos
   Activa o desactiva permisos como borrar mensajes, expulsar miembros o gestionar canales.
4. Asigna el rol
   Haz clic derecho sobre un miembro en la lista (en el móvil, mantén pulsado) y añade el rol.

> Solo puedes gestionar roles y miembros por debajo de tu rol más alto. Un rol con permiso de administrador puede hacerlo todo; dalo con cuidado.

## Permisos de canal

En la sección de permisos de los ajustes de un canal puedes fijar permisos para roles o miembros concretos solo en ese canal; por ejemplo, hacer que un canal solo lo vea un rol.

- Un canal sin permisos propios usa los de su categoría.
- La primera vez que cambias un canal, se copian en él los permisos de la categoría y a partir de ahí solo cambia ese canal.
- Si un miembro tiene varios roles, el permiso que concede un rol gana sobre el que deniega otro.

Quien no ve un canal tampoco ve sus mensajes ni su chat de voz.`,
  },

  "cancel-descall-plus": {
    title: "¿Cómo cancelo mi suscripción a Descall+?",
    summary: "Desactiva la renovación; tu membresía dura hasta el final del periodo. Las suscripciones de App Store o Google Play se cancelan en la tienda.",
    keywords: ["descall+", "suscripción", "cancelar", "renovación", "plus"],
    body: `Puedes cancelar Descall+ cuando quieras. La cancelación desactiva la renovación; tu membresía dura hasta el final del periodo pagado.

## Cancela en Descall

1. Abre la página de membresía
   En la página de Descall+, entra en "Membresía e impulsos".
2. Cancela
   Pulsa cancelar y elige un motivo. Antes de cancelar verás cómo afecta a los servidores que impulsas.
3. Confirma
   Confirma la cancelación. La página muestra la fecha en que termina tu membresía.

Si cambias de opinión, puedes volver a activar la renovación en la misma página antes de esa fecha.

## Si la compraste en App Store o Google Play

Las suscripciones de una tienda de apps se gestionan en esa tienda. El botón de App Store te lleva directamente a tus suscripciones. En Google Play, usa **Play Store › Pagos y suscripciones**.

> Cuando termina tu membresía, los impulsos que diste a servidores se retiran unos días después y se avisa antes a los propietarios.

Si el equipo de Descall te dio la membresía, no tienes que cancelarla; termina sola.`,
  },

  "earn-descoin": {
    title: "¿Cómo gano DesCoin?",
    summary: "Gana DesCoin con la recompensa diaria, el chat de voz, compartiendo pantalla y escribiendo mensajes, y gástalos en la tienda.",
    keywords: ["descoin", "monedas", "ganar", "recompensa diaria", "tienda"],
    body: `Los DesCoin son los puntos que usas en la tienda de Descall para cosméticos como banners, efectos de avatar y colores de tarjeta. No se pueden cambiar por dinero real.

## Formas de ganar

- **Recompensa diaria:** recoge tu recompensa cada día. Los días seguidos amplían tu racha y suben la recompensa.
- **Chat de voz:** ganas DesCoin mientras hablas con un amigo o en un canal de voz de un servidor. Tu micrófono debe estar activado y tiene que haber al menos otra persona.
- **Compartir pantalla:** también ganas mientras compartes tu pantalla.
- **Mensajes:** hasta 30 DesCoin por hora y 60 al día. Cuentan los mensajes con al menos dos letras o números; repetir el mismo texto y escribir más de una vez cada 15 segundos no cuenta.
- **Rachas y tareas:** mantener una racha de mensajes con amigos y los pasos del plan del primer día también dan recompensas.

> Lo que ganas por actividad tiene un límite diario. Al alcanzarlo verás un aviso breve; se reinicia al día siguiente.

## Sigue tu saldo

En **Ajustes › Monedero y ganancias** ves cuánto ganaste hoy, cuánto te falta para los límites y el historial del monedero. Después de una llamada también ves un resumen de lo que ganaste en ella.`,
  },

  "delete-account": {
    title: "¿Cómo elimino mi cuenta?",
    summary: "Tu cuenta se cierra al momento y se elimina para siempre si no inicias sesión en 14 días.",
    keywords: ["eliminar cuenta", "cerrar cuenta", "congelar", "rgpd"],
    body: `Al eliminar tu cuenta, se cierra al momento y se borra para siempre a los 14 días. Si vuelves a iniciar sesión en ese plazo, la eliminación se cancela.

## Elimina tu cuenta

1. Abre la gestión de la cuenta
   Ve a **Ajustes › Mi cuenta › Gestión de la cuenta**.
2. Inicia la eliminación
   Elige "Eliminar cuenta".
3. Confirma
   Introduce tu contraseña. Si no tienes (entras con Google o Apple), escribe tu nombre de usuario para confirmar.

Al empezar la eliminación se cierra tu sesión en todos los dispositivos.

## ¿Qué pasa a los 14 días?

- Se borran tu perfil, tus amistades, tus ajustes y los datos que solo son tuyos.
- Los mensajes que enviaste en chats compartidos quedan con el nombre "Usuario eliminado" para que el historial de los demás tenga sentido.
- Si tienes una suscripción a Descall+, te recomendamos cancelarla antes.

> Si quieres una copia de tus datos antes de eliminar, consulta [¿Cómo descargo mis datos?](/es/articles/download-my-data)

## Congelar en lugar de eliminar

Si solo quieres un descanso, usa "Congelar cuenta" en la misma sección. Tu perfil se oculta; al volver a entrar, todo sigue donde lo dejaste.`,
  },

  "download-my-data": {
    title: "¿Cómo descargo mis datos?",
    summary: "Tu perfil, los mensajes que enviaste y tus ajustes se preparan en un solo archivo.",
    keywords: ["descargar datos", "exportar", "rgpd", "datos personales"],
    body: `Puedes descargar una copia de tus datos en Descall en un solo archivo. Es la forma más rápida de ejercer tu derecho de acceso según la ley de protección de datos.

## Pide una exportación

1. Abre la gestión de la cuenta
   En **Ajustes › Mi cuenta › Gestión de la cuenta**, entra en "Descargar mis datos".
2. Confirma que eres tú
   Por seguridad, introduce tu contraseña. Si no tienes, introduce el código de tu app de autenticación.
3. Guarda el archivo
   El archivo se descarga cuando está listo. En iPhone puedes guardarlo en Archivos desde el menú compartir.

## ¿Qué contiene el archivo?

- Los datos de tu perfil y tus ajustes
- Los mensajes que enviaste (mensajes privados, grupos y canales de servidor)
- Tus amistades, las personas que bloqueaste y tus membresías
- Tus movimientos de DesCoin, compras en la tienda e insignias
- Los comentarios y denuncias que enviaste

El archivo está en formato JSON; tu contraseña, tus claves de autenticación y tus tokens de sesión nunca se incluyen.

> Puedes pedir hasta 3 exportaciones al día. Para otras solicitudes de privacidad (rectificación, oposición, etc.), envíanos una solicitud de soporte.`,
  },

  "block-and-report": {
    title: "Bloquear y denunciar a alguien",
    summary: "Bloquea a quien te moleste y denuncia a nuestro equipo los comportamientos que incumplen las normas.",
    keywords: ["bloquear", "denunciar", "acoso", "spam", "abuso"],
    body: `Puedes bloquear a quien te moleste y denunciar al equipo de Descall los comportamientos que incumplen las normas.

## Bloquear

1. Abre el perfil
   Pulsa el nombre o la foto de perfil de la persona.
2. Bloquea
   Elige "Bloquear" en el menú y confirma.

La persona bloqueada no puede enviarte mensajes privados ni solicitudes de amistad. Puedes desbloquearla en **Ajustes › Seguridad › Usuarios bloqueados**.

## Denunciar

1. Abre la ventana de denuncia
   Elige "Denunciar" en el menú del perfil.
2. Elige un motivo
   Elige un motivo como acoso, discurso de odio, amenazas, spam, estafa, suplantación, contenido sexual o compartir datos personales, y escribe brevemente qué pasó.
3. Envía
   Tu denuncia llega a nuestro equipo. La persona denunciada no ve quién la denunció.

> [!warn] Si alguien corre peligro inmediato, llama primero al número de emergencias local. Las denuncias en Descall no sustituyen a la ayuda de emergencia.

En los servidores, los moderadores también pueden aislar, expulsar o vetar a miembros.`,
  },

  "windows-app-smartscreen": {
    title: "Descargar la app de Windows y el aviso de SmartScreen",
    summary: "Descarga el instalador desde descall.com; SmartScreen puede pedirte que lo confirmes la primera vez.",
    keywords: ["windows", "descargar", "instalar", "smartscreen", "app de escritorio", "exe"],
    body: `La app de Descall para Windows ofrece un sonido más estable que el navegador, pulsar para hablar y compartir pantalla con sonido. Se actualiza sola.

## Descarga e instala

1. Descarga el instalador
   Ve a descall.com/download y pulsa la descarga para Windows.
2. Ejecuta el archivo
   Abre el instalador en tu carpeta de descargas.
3. Inicia sesión
   Al terminar, Descall se abre; inicia sesión con tu cuenta.

## Si ves un aviso de SmartScreen

Como Descall es una app independiente, Windows SmartScreen puede pedirte que confirmes el instalador la primera vez. Pulsa "Más información" en el aviso y después "Ejecutar de todas formas".

> [!warn] Descarga el instalador solo desde descall.com. No ejecutes archivos de otros sitios ni enviados por mensaje.

## Otros dispositivos

- Consigue la app para iPhone y iPad en el App Store. La app para Android está en camino; mientras tanto, abre descall.com/app en el navegador del teléfono.
- No hay app de escritorio para macOS ni Linux; usa Descall en el navegador en esos ordenadores.`,
  },

  "notifications-not-arriving": {
    title: "No me llegan las notificaciones",
    summary: "Revisa los permisos del dispositivo, los ajustes de notificaciones de Descall y los chats silenciados.",
    keywords: ["notificaciones", "no llegan", "push", "silenciado", "avisos"],
    body: `Si no llegan las notificaciones de mensajes o llamadas, la causa suele ser un permiso o un chat silenciado.

## Permisos del dispositivo

1. Revisa el permiso de notificaciones
   En iPhone, actívalo en **Ajustes › Notificaciones › Descall**; en Android, en la sección de notificaciones de la información de la app. En el navegador, permite las notificaciones desde el candado de la barra de direcciones.
2. Revisa Concentración y No molestar
   Un modo de concentración del móvil o del ordenador puede silenciar las notificaciones.

## Ajustes de Descall

- En **Ajustes › Notificaciones**, comprueba que las notificaciones de menciones estén activadas.
- Si un chat sigue en silencio, abre Notificaciones en su menú y elige "Todos los mensajes" o "Solo @menciones". Si está silenciado por un tiempo, pulsa "Activar sonido".
- Si silenciaste un servidor, sus canales solo te avisan cuando alguien te menciona.
- En la app de Windows, si pausaste las notificaciones con clic derecho en el icono de Descall de la barra de tareas, quita la pausa.

> Si la "Vista previa del mensaje" está desactivada, las notificaciones llegan pero sin el texto; no es un error.

## ¿Siguen sin llegar?

Cierra sesión en Descall y vuelve a entrar. Al iniciar sesión, tu dispositivo se registra de nuevo para recibir notificaciones.`,
  },
};
