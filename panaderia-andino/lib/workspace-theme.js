'use strict';
const fs=require('node:fs');
const path=require('node:path');
const css=fs.readFileSync(path.join(__dirname,'../workspace-theme.css'),'utf8');
const id='ms-workspace-theme';
function applyWorkspaceTheme(html){
 if(typeof html!=='string'||!/<\/body>\s*<\/html>\s*$/.test(html))throw new Error('Missing MATTSYSTEM application shell');
 if(css.includes('</style>'))throw new Error('Invalid workspace theme');
 const clean=html.replace(/<style id="ms-workspace-theme">[\s\S]*?<\/style>\s*/g,'');
 return clean.replace(/<\/body>\s*<\/html>\s*$/,closing=>'<style id="'+id+'">\n'+css+'</style>\n'+closing);
}
module.exports={applyWorkspaceTheme};
