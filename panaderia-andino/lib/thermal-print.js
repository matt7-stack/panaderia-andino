'use strict';
function validate(input){
 if(!input||!['sale','order'].includes(input.documentKind))return null;
 const {documentKind,widthMm,marginMm,template}=input;
 const destination=typeof input.destination==='string'?input.destination.trim():null;
 if(!Number.isInteger(widthMm)||widthMm<48||widthMm>120||!Number.isInteger(marginMm)||marginMm<0||marginMm>10||marginMm*2>=widthMm||!['standard','compact','kitchen'].includes(template)||(template==='kitchen'&&documentKind!=='order')||destination===null||destination.length>60||/[\x00-\x1F\x7F]/.test(destination))return null;
 return {documentKind,widthMm,marginMm,template,destination};
}
function defaults(kind){return {documentKind:kind,widthMm:80,marginMm:3,template:'standard',destination:kind==='sale'?'Caja':'Mostrador'}}
function fromRow(row,kind){return validate({documentKind:kind,widthMm:Number(row?.width_mm),marginMm:Number(row?.margin_mm),template:row?.template,destination:row?.destination})||defaults(kind)}
module.exports={validate,defaults,fromRow};
