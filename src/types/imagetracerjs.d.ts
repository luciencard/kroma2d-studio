declare module 'imagetracerjs' {
  export interface ImageTracerOptions {
    ltres?: number;
    qtres?: number;
    pathomit?: number;
    colorsampling?: number;
    numberofcolors?: number;
    mincolorratio?: number;
    colorquantcycles?: number;
    scale?: number;
    roundcoords?: number;
    blurradius?: number;
    blurdelta?: number;
    strokewidth?: number;
    linefilter?: boolean;
    rightangleenhance?: boolean;
  }
  const ImageTracer: {
    imagedataToSVG: (imgd: ImageData, options?: ImageTracerOptions | string) => string;
  };
  export default ImageTracer;
}
