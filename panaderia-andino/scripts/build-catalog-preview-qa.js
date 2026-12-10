'use strict';
const fs=require('node:fs'),path=require('node:path');
const target=path.join(__dirname,'../qa-public');fs.mkdirSync(target,{recursive:true});
fs.writeFileSync(path.join(target,'index.html'),'<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>MATTSYSTEM QA</title><h1>Catálogo de demostración</h1><p>Solo datos ficticios. No ingreses datos personales.</p><a href="/catalogo/mattsystem-demo-catalogo-qa">Abrir demostración</a></html>');
