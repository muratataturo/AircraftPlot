"""Original executable name. Use python -m aircraftplot for batch workflows."""

from aircraftplot.cli import main
from arguments import DroneArguments as Arguments

__all__ = ["Arguments"]

if __name__ == "__main__":
    raise SystemExit(main(default="drone", interactive=True))
