import { createSupplierQuotes } from '@almash/kit/supplier-quotes/server';
import { storage } from '@/integrations/storage';
import { door, Refusal } from '@/lib/db/repo';
import { crossSite } from '@/server/sign-docs';
import { currentStaff } from '@/server/staff';

// Supplier quotes (kit supplier-quotes, 0291): GET ?file= gives the file of a quote, POST saves. The database checks the role.
export const dynamic = 'force-dynamic';
const quotes = createSupplierQuotes<{ id: string }>({
  door: (staff, kind, name, p) => door(staff.id, kind, name, p),
  store: () => storage(), isRefusal: (e) => e instanceof Refusal && ['P0001', '42501'].includes(e.code ?? ''), crossSite
});
export const GET = async (req: Request) => quotes(req, await currentStaff());
export const POST = GET;
