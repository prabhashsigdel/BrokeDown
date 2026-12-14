// Only the flags used on the board are bundled (Vite turns each import into a URL).
import br from 'flag-icons/flags/4x3/br.svg';
import gb from 'flag-icons/flags/4x3/gb.svg';
import inFlag from 'flag-icons/flags/4x3/in.svg';
import it from 'flag-icons/flags/4x3/it.svg';
import jp from 'flag-icons/flags/4x3/jp.svg';
import np from 'flag-icons/flags/4x3/np.svg';
import th from 'flag-icons/flags/4x3/th.svg';
import us from 'flag-icons/flags/4x3/us.svg';

export const FLAGS: Record<string, string> = { br, gb, in: inFlag, it, jp, np, th, us };
