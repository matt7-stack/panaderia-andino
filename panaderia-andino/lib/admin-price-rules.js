'use strict';
// A historical price may exist on an unavailable module. The catalogue form
// submits the entire catalogue, including its disabled inputs. Preserve an
// unchanged historical price without accepting any new nonzero price there.
function invalidUnimplementedPrice(requested, current) {
  if (!current) return true;
  if (current.implemented === true) return false;
  if (requested.monthly_price === 0 && requested.setup_price === 0) return false;
  return requested.monthly_price !== Number(current.monthly_price) ||
    requested.setup_price !== Number(current.setup_price);
}
module.exports = { invalidUnimplementedPrice };
