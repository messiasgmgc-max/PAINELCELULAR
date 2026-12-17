import Downloads from './Downloads';
import { release } from './release';

export const metadata = { title: 'Downloads | Phone Center', description: 'Baixe o Phone Center para Windows e Android.' };
export const revalidate = 120;

export default async function PaginaDownload() {
  return <Downloads inicial={await release()} />;
}
