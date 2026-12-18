"""Original executable name. Use python -m aircraftplot for batch workflows."""

from aircraftplot.cli import main
from arguments import NormalArguments as Arguments

__all__ = ["Arguments"]

if __name__ == "__main__":
    raise SystemExit(main(default="a320_dist", interactive=True))
