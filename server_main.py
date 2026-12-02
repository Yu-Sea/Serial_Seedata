"""Entry point used by PyInstaller and by simple source deployments."""

from serial_seedata.server import main

raise SystemExit(main())
