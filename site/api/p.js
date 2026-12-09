// La página del expediente, /p/<login>, con su propia URL en las etiquetas.
//
// p.html es un archivo estático y el mismo para todos los logins: el login lo
// lee el navegador desde la ruta. Pero LinkedIn, X y Telegram no ejecutan
// JavaScript al armar la vista previa de un enlace: leen `canonical` y
// `og:url`, que en el archivo dicen /p a secas, y guardan esa URL en lugar de la
// que pegó la persona. Resultado: todo expediente compartido llevaba a /p.
//
// Esta función sirve el mismo p.html con esas dos etiquetas apuntando a
// /p/<login>. No lee la cadena ni llama a GitHub: el contenido sigue
// cargándose en el navegador, igual que antes.

const fs = require("fs");
const path = require("path");

const SITE = "https://www.mergit.xyz";
const LOGIN_OK = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

let plantilla = null;

async function pagina(req) {
  if (plantilla) return plantilla;
  try {
    plantilla = fs.readFileSync(path.join(__dirname, "..", "p.html"), "utf8");
  } catch {
    // Si el archivo no viajó con la función, se pide al propio sitio.
    const host = req.headers["x-forwarded-host"] || req.headers.host || "www.mergit.xyz";
    const res = await fetch(`https://${host}/p`);
    if (!res.ok) throw new Error(String(res.status));
    plantilla = await res.text();
  }
  return plantilla;
}

module.exports = async (req, res) => {
  let html;
  try {
    html = await pagina(req);
  } catch (e) {
    return res.status(502).send("could not load the builder record page");
  }

  const login = String(req.query.login || "");
  // Un login inválido recibe la página tal cual: ella misma explica el error.
  if (LOGIN_OK.test(login)) {
    const url = `${SITE}/p/${login}`;
    html = html
      .replace('<link rel="canonical" href="https://www.mergit.xyz/p">', `<link rel="canonical" href="${url}">`)
      .replace('<meta property="og:url" content="https://www.mergit.xyz/p">', `<meta property="og:url" content="${url}">`);
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).send(html);
};
